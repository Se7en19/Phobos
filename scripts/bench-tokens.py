#!/usr/bin/env python3
"""Mide cuántos tokens gasta cada agente según desde dónde se use: su CLI oficial o Phobos.

  python3 scripts/bench-tokens.py history                        # gratis: sesiones de Claude ya guardadas
  python3 scripts/bench-tokens.py run [-n 3] [--provider codex]  # A/B en vivo: CLI oficial vs Phobos
  ... run --candidate "<flags>"                                  # tercer brazo: Phobos + flags a evaluar

Para un proveedor nuevo: añade su entrada a PROVIDERS (comando oficial, flags de Phobos y lector de uso),
lista las herramientas que carga por defecto, mide cada una con --candidate y lleva a agent.rs solo las
podas que bajan tokens sin bajar Pass@1.

Métricas (las que se publican al comparar herramientas de ahorro, p. ej. TokenEconomizer):
  cold-start   tokens enviados antes de que el agente haga nada útil (primer request de la sesión)
  tokens/tarea entrada (nueva + caché) y salida, por tarea
  costo/tarea  USD equivalente a precio de API con caché. Phobos corre con suscripciones: no es lo que pagas,
               es el proxy de cuota (la caché leída pesa ~10 % y la escrita ~125 % de la entrada normal)
  Pass@1       la respuesta contiene lo esperado (verificable, sin juez)
  turnos, latencia
Se reporta la mediana de n corridas y el % frente al CLI oficial.

VS Code usa el mismo motor y el mismo ~/.claude que el CLI; no se automatiza sin cabeza, así que
sale de `history` (campo `entrypoint` = claude-vscode) y `run` usa el CLI como su equivalente.
"""
import argparse, json, os, shlex, statistics as st, subprocess, sys, time
from collections import defaultdict
from pathlib import Path

HOME = Path.home()
PROJECT = Path(__file__).resolve().parent.parent
PHOBOS_HOME = HOME / ".local/share/dev.phobos.app/claude"

# tarea → (prompt, textos que deben aparecer en la respuesta). Respuestas verificadas contra el código.
TASKS = {
    "hola": ("Responde solo: OK", ["ok"]),
    "resume": ("En src-tauri/src, ¿en qué archivo y función se añade el flag --resume para Claude? Responde en una línea.", ["agent.rs", "build_command"]),
    "proveedores": ("¿Qué variantes tiene el enum ProviderId de src-tauri/src/providers.rs? Solo los nombres.", ["codex", "claude", "opencode", "command"]),
    "limite_mcp": ("¿Cuál es el número máximo de servidores MCP que acepta src-tauri/src/mcp.rs? Solo el número y el nombre de la constante.", ["16", "max_servers"]),
}
EXPECT = {prompt: words for prompt, words in TASKS.values()}
med = lambda xs: st.median(xs) if xs else 0
total_in = lambda u: u.get("input_tokens", 0) + u.get("cache_creation_input_tokens", 0) + u.get("cache_read_input_tokens", 0)


def history():
    """Cold-start real: primer request de cada sesión guardada, por punto de entrada."""
    roots = {"cli/vscode": HOME / ".claude/projects", "phobos": PHOBOS_HOME / "projects"}
    rows = defaultdict(list)
    for origin, root in roots.items():
        for f in root.glob("*/*.jsonl"):
            for line in f.open(errors="ignore"):
                try: d = json.loads(line)
                except ValueError: continue
                u = (d.get("message") or {}).get("usage") if d.get("type") == "assistant" else None
                if u and not d.get("isSidechain"):
                    rows["phobos" if origin == "phobos" else d.get("entrypoint", "?")].append(total_in(u))
                    break  # solo el primer request de la sesión
    print("| origen | sesiones | cold-start mediana | mín | máx |\n|---|---|---|---|---|")
    for k, t in sorted(rows.items()):
        print(f"| {k} | {len(t)} | {med(t):,.0f} | {min(t):,} | {max(t):,} |")
    print("\nDepende de los plugins y skills activos en cada momento; para comparar en igualdad usa `run`.")


def isolate_phobos_home():
    # Igual que prepare_claude_home en agent.rs: que ~/.claude/CLAUDE.md no entre subiendo por los directorios.
    p = PHOBOS_HOME / "settings.json"
    s = json.loads(p.read_text()) if p.is_file() else {}
    s["claudeMdExcludes"] = [f"{HOME}/.claude/**"]
    p.write_text(json.dumps(s))


# Flags que agent.rs pasa hoy además del aislamiento; mantener en sincronía con build_provider_command_with_mcp.
CLAUDE_PHOBOS = ["--disallowedTools", "CronCreate,CronDelete,CronList,DesignSync,EnterWorktree,ExitWorktree,ListAgents,"
                 "McpTaskCheck,Monitor,PushNotification,RemoteTrigger,ReportFindings,ScheduleWakeup,SendMessage,TaskStop,Skill"]
CODEX_PHOBOS = ["--ignore-user-config", "--ignore-rules", "--config", "skills.include_instructions=false",
                "--config", 'approval_policy="never"', "--disable", "apps", "--disable", "image_generation",
                "--disable", "sleep_tool", "--disable", "goals"]
CANDIDATE = []  # --candidate: flags extra a medir antes de llevarlos a agent.rs


def claude_cmd(arm, prompt, model):
    env = {k: v for k, v in os.environ.items() if k != "CLAUDE_CODE_PLUGIN_DIRS"}
    if arm == "cli":
        # settings.json de usuario vuelve a inyectar el mod enrutador-modelos (y cambia el modelo pedido): se anula
        # aquí para que los dos brazos usen el mismo modelo. ponytail: quitar si tu ~/.claude no lo trae.
        extra = ["--settings", '{"env":{"CLAUDE_CODE_PLUGIN_DIRS":""}}']
    else:
        env["CLAUDE_CONFIG_DIR"] = str(PHOBOS_HOME)
        extra = CLAUDE_PHOBOS + (CANDIDATE if arm == "candidato" else [])
    model = ["--model", model] if model else []
    return ["claude", "-p", prompt, "--output-format", "json", "--permission-mode", "plan", "--no-session-persistence", *model, *extra], env


def claude_usage(stdout, prompt):
    r = json.loads(stdout)
    # Se suma todo lo que el CLI envió (modelUsage). El modelo que atiende la petición principal puede cambiar
    # de una corrida a otra aunque se pida --model (visto en la sesión de desarrollo), así que los tokens son la
    # métrica estable y el USD solo es comparable si "modelos" coincide.
    mu = (r.get("modelUsage") or {}).values()
    tok = lambda m: m.get("inputTokens", 0) + m.get("cacheReadInputTokens", 0) + m.get("cacheCreationInputTokens", 0)
    return {
        "in": sum(map(tok, mu)), "cw": sum(m.get("cacheCreationInputTokens", 0) for m in mu),
        "out": sum(m.get("outputTokens", 0) for m in mu), "usd": sum(m.get("costUSD", 0) for m in mu),
        "modelos": sorted(k.split("-")[1] for k in (r.get("modelUsage") or {})),
        "turns": r.get("num_turns", 0), "ms": r.get("duration_ms", 0),
        "ok": not r.get("is_error") and all(w in (r.get("result") or "").lower() for w in EXPECT[prompt]),
    }


def codex_cmd(arm, prompt, model):
    # Como Phobos sin carpeta propia de Codex: misma sesión (~/.codex), sin su config.toml en el brazo phobos.
    extra = [] if arm == "cli" else CODEX_PHOBOS + (CANDIDATE if arm == "candidato" else [])
    model = ["--model", model] if model else []
    return ["codex", "exec", "--json", "--skip-git-repo-check", "--sandbox", "read-only", *model, *extra, "--", prompt], dict(os.environ)


def codex_usage(stdout, prompt):
    usage, text, tools = defaultdict(int), "", 0
    for line in stdout.splitlines():
        try: d = json.loads(line)
        except ValueError: continue
        if d.get("type") == "turn.completed":
            for k, v in d["usage"].items(): usage[k] += v
        item = d.get("item") or {}
        if d.get("type") == "item.completed":
            if item.get("type") == "agent_message": text = item.get("text", "")
            else: tools += 1
    if not usage: raise ValueError("sin turn.completed")
    # input_tokens ya incluye los cacheados. Codex no da precio: el USD queda en 0 y se compara por tokens.
    return {"in": usage["input_tokens"], "cw": usage["cache_write_input_tokens"], "out": usage["output_tokens"],
            "usd": 0, "modelos": [], "turns": tools + 1, "ms": 0,
            "ok": all(w in text.lower() for w in EXPECT[prompt])}


PROVIDERS = {"claude": (claude_cmd, claude_usage, "sonnet"), "codex": (codex_cmd, codex_usage, None)}
PROVIDER = "claude"


def run_once(arm, prompt, model):
    build, usage, _ = PROVIDERS[PROVIDER]
    cmd, env = build(arm, prompt, model)
    t = time.time()
    p = subprocess.run(cmd, cwd=PROJECT, env=env, capture_output=True, text=True, timeout=600, stdin=subprocess.DEVNULL)
    try: r = usage(p.stdout, prompt)
    except (ValueError, KeyError): return {"error": (p.stderr or p.stdout)[-300:]}
    r["ms"] = r["ms"] or int((time.time() - t) * 1000)
    return r


def arms():
    return ("cli", "phobos", "candidato") if CANDIDATE else ("cli", "phobos")


def run(n, model, out):
    if PROVIDER == "claude" and not (PHOBOS_HOME / ".credentials.json").is_file():
        sys.exit(f"Inicia sesión en la carpeta de Phobos: CLAUDE_CONFIG_DIR={PHOBOS_HOME} claude, luego /login")
    if PROVIDER == "claude": isolate_phobos_home()
    results = defaultdict(list)
    with open(out, "a") as log:
        for task, (prompt, _) in TASKS.items():
            for i in range(n):
                for arm in arms():  # alternados para que ni la caché ni la hora favorezcan a uno
                    r = run_once(arm, prompt, model)
                    log.write(json.dumps({"provider": PROVIDER, "task": task, "arm": arm, "i": i, "model": model, **r}) + "\n"); log.flush()
                    if "error" in r: print(f"! {arm}/{task}: {r['error']}", file=sys.stderr); continue
                    results[(task, arm)].append(r)
                    print(f"{task:12} {arm:6} in={r['in']:>7,} out={r['out']:>5} ${r['usd']:.4f} ok={r['ok']}", flush=True)
    report(results, model, n)


def report_file(path):
    """Rehace la tabla desde un .jsonl guardado, sin gastar cuota."""
    global PROVIDER, CANDIDATE
    rows = [json.loads(line) for line in open(path)]
    results = defaultdict(list)
    for r in rows:
        if "error" not in r: results[(r["task"], r["arm"])].append(r)
    PROVIDER = rows[0].get("provider", "claude")
    CANDIDATE = ["x"] if any(r["arm"] == "candidato" for r in rows) else []
    report(results, rows[0].get("model"), max(r["i"] for r in rows) + 1)


def report(results, model, n):
    print(f"\nproveedor={PROVIDER}, modelo={model or 'por defecto'}, n={n} por celda (mediana)\n")
    print("| tarea | brazo | entrada | escr. caché | salida | USD eq. API | turnos | s | Pass@1 | Δ entrada | Δ USD |\n|---|---|---|---|---|---|---|---|---|---|---|")
    totals = defaultdict(lambda: [0, 0.0])
    for task in TASKS:
        base = results.get((task, "cli"), [])
        for arm in arms():
            rs = results.get((task, arm), [])
            if not rs: continue
            tin, usd = med([r["in"] for r in rs]), med([r["usd"] for r in rs])
            btin, busd = med([r["in"] for r in base]), med([r["usd"] for r in base])
            totals[arm][0] += tin; totals[arm][1] += usd
            delta = lambda a, b: "—" if arm == "cli" or not b else f"{(a - b) / b:+.0%}"
            print(f"| {task} | {arm} | {tin:,.0f} | {med([r['cw'] for r in rs]):,.0f} | {med([r['out'] for r in rs]):,.0f} | {usd:.4f} | {med([r['turns'] for r in rs]):.0f} | {med([r['ms'] for r in rs]) / 1000:.1f} | {sum(r['ok'] for r in rs)}/{len(rs)} | {delta(tin, btin)} | {delta(usd, busd)} |")
    seen = defaultdict(set)
    for (task, arm), rs in results.items():
        for r in rs: seen[task].add((arm, tuple(r["modelos"])))
    for task, v in seen.items():
        if len({m for _, m in v}) > 1: print(f"AVISO {task}: modelos distintos entre corridas/brazos {sorted(v)}; el USD no es comparable")
    ci, cu = totals["cli"]
    for arm in arms()[1:]:
        pi, pu = totals[arm]
        if ci and pi:
            usd = f"; USD {cu:.4f} → {pu:.4f} ({(pu - cu) / cu:+.0%})" if cu else ""
            print(f"Suite {arm}: entrada {ci:,.0f} → {pi:,.0f} ({(pi - ci) / ci:+.0%}){usd}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("history")
    sub.add_parser("report").add_argument("file")
    r = sub.add_parser("run")
    r.add_argument("-n", type=int, default=3)
    r.add_argument("--provider", choices=PROVIDERS, default="claude")
    r.add_argument("--model", help="por defecto: sonnet en Claude, el del CLI en Codex")
    r.add_argument("--out", help="por defecto: bench/<proveedor>-<fecha>.jsonl")
    r.add_argument("--candidate", default="", help='flags extra para un tercer brazo, p. ej. "--tools Bash,Read"')
    a = ap.parse_args()
    if a.cmd == "history": history(); sys.exit()
    if a.cmd == "report": report_file(a.file); sys.exit()
    CANDIDATE, PROVIDER = shlex.split(a.candidate), a.provider
    (PROJECT / "bench").mkdir(exist_ok=True)
    out = a.out or str(PROJECT / "bench" / f"{PROVIDER}-{time.strftime('%Y-%m-%d')}.jsonl")
    run(a.n, a.model or PROVIDERS[PROVIDER][2], out)
