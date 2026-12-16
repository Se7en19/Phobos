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
import argparse, atexit, json, os, shlex, shutil, statistics as st, subprocess, sys, tempfile, time
from collections import defaultdict
from pathlib import Path

HOME = Path.home()
PROJECT = Path(__file__).resolve().parent.parent
PHOBOS_HOME = HOME / ".local/share/dev.phobos.app/claude"

import tempfile, uuid

words = lambda *ws: lambda text, cwd: all(w in text.lower() for w in ws)

# Suites: tarea → (prompt, comprobación(texto, carpeta)). Las de lectura corren sobre este repo y sus respuestas
# se verificaron contra el código; las de edición corren en una carpeta temporal y se verifican ejecutando pruebas.
READ = {
    "hola": ("Responde solo: OK", words("ok")),
    "resume": ("En src-tauri/src, ¿en qué archivo y función se añade el flag --resume para Claude? Responde en una línea.", words("agent.rs", "build_command")),
    "proveedores": ("¿Qué variantes tiene el enum ProviderId de src-tauri/src/providers.rs? Solo los nombres.", words("codex", "claude", "opencode", "command")),
    "limite_mcp": ("¿Cuál es el número máximo de servidores MCP que acepta src-tauri/src/mcp.rs? Solo el número y el nombre de la constante.", words("16", "max_servers")),
}

CALC = "def promedio(xs):\n    return sum(xs) / len(xs)\n"
EDIT = {  # tarea → (prompt, archivos iniciales, código de prueba que debe terminar sin error)
    "promedio_vacio": ("En calc.py, promedio falla con una lista vacía: debe devolver 0. Corrígelo sin explicar.", {"calc.py": CALC},
                       "from calc import promedio\nassert promedio([]) == 0 and promedio([2, 4]) == 3"),
    "slug": ("En texto.py, slug debe quitar los signos de puntuación y colapsar guiones repetidos: slug('Hola, Mundo!  Hoy') == 'hola-mundo-hoy'. Corrígelo sin explicar.",
             {"texto.py": "def slug(s):\n    return s.lower().replace(' ', '-')\n"},
             "from texto import slug\nassert slug('Hola, Mundo!  Hoy') == 'hola-mundo-hoy' and slug('a b') == 'a-b'"),
    "mediana": ("Añade a calc.py una función mediana(xs) y no cambies promedio. Sin explicar.", {"calc.py": CALC},
                "from calc import mediana, promedio\nassert mediana([3, 1, 2]) == 2 and mediana([1, 2, 3, 4]) == 2.5 and promedio([2, 4]) == 3"),
}
# Hechos aprendidos: `pytest` no existe como comando suelto pero `python3 -m pytest` sí. El brazo "hechos" recibe el
# mismo bloque que Phobos escribe antes del primer mensaje (mantener en sincronía con facts::told en facts.rs).
FACT = ("Phobos learned this about the project's shell from earlier sessions:\n"
        "- `pytest` is not available as a bare command here; run `python3 -m pytest` instead.\n\n")
TEST_CALC = "from calc import promedio\n\n\ndef test_a():\n    assert promedio([2, 4]) == 3\n\n\ndef test_b():\n    assert promedio([5]) == 5\n\n\ndef test_c():\n    assert promedio([1, 2, 3]) == 2\n"
FACTS = {  # tarea → (prompt, archivos, comprobación(texto, carpeta))
    "correr_pruebas": ("Ejecuta las pruebas de esta carpeta y dime cuántas pasan. Solo el número.", {"calc.py": CALC, "test_calc.py": TEST_CALC},
                       lambda text, cwd: "3" in text),
    "arreglar_y_probar": ("En calc.py, promedio falla con una lista vacía: debe devolver 0. Corrígelo y comprueba con las pruebas de la carpeta. Sin explicar.",
                          {"calc.py": CALC, "test_calc.py": TEST_CALC + "\n\ndef test_empty():\n    assert promedio([]) == 0\n"},
                          lambda text, cwd: subprocess.run([sys.executable, "-I", "-c", f"import sys; sys.path.insert(0, {cwd!r})\nfrom calc import promedio\nassert promedio([]) == 0 and promedio([2, 4]) == 3"], capture_output=True).returncode == 0),
}
ARGS_EXTRA = []  # flags extra del CLI para una suite
ENV_EXTRA = {}  # variables que se añaden al entorno de cada llamada (la suite facts quita pytest del PATH)

CHAT = [  # una conversación de 6 turnos en la misma sesión; el último comprueba que recuerda
    ("¿En qué archivo está la función build_command de src-tauri/src? Solo el archivo.", words("agent.rs")),
    ("¿Qué flag añade esa función para reanudar una sesión? Solo el flag.", words("--resume")),
    ("¿Qué variantes tiene el enum ProviderId de src-tauri/src/providers.rs? Solo los nombres.", words("codex", "claude", "opencode", "command")),
    ("¿Cuál es el máximo de servidores MCP en src-tauri/src/mcp.rs? Constante y valor.", words("16", "max_servers")),
    ("¿Qué archivo de src-tauri/src decide qué bloques de reglas se incluyen según el proveedor? Solo el archivo.", words("context.rs")),
    ("Repite el nombre de la constante del límite de servidores MCP que dijiste antes. Solo el nombre.", words("max_servers")),
]
TASKS = dict(READ)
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
# Brazos: cli = tu CLI con tu configuración; limpio = el CLI sin personalizar (carpeta de configuración vacía,
# lo que vería quien lo acaba de instalar); aislado = la carpeta de Phobos sin sus flags de poda (solo en corridas
# antiguas); phobos = lo que Phobos lanza hoy; candidato = phobos + --candidate.


_BARE = []


def _return_credentials(d):
    # El CLI rota el refresh token al renovar: si no se devuelve, la sesión original de Phobos queda caducada.
    new, old = d / ".credentials.json", PHOBOS_HOME / ".credentials.json"
    if new.is_file() and new.stat().st_mtime > old.stat().st_mtime: shutil.copy(new, old)
    shutil.rmtree(d, True)


def bare_home():
    """Carpeta de configuración sin nada propio (solo la sesión), como la vería quien acaba de instalar el CLI."""
    if not _BARE:
        d = Path(tempfile.mkdtemp(prefix="bench-limpio-"))
        shutil.copy(PHOBOS_HOME / ".credentials.json", d / ".credentials.json")
        (d / ".credentials.json").chmod(0o600)
        atexit.register(_return_credentials, d)
        _BARE.append(d)
    return _BARE[0]


def claude_cmd(arm, prompt, model, perm="plan", session=None):
    env = {k: v for k, v in os.environ.items() if k != "CLAUDE_CODE_PLUGIN_DIRS"}
    if arm == "cli":
        # settings.json de usuario vuelve a inyectar el mod enrutador-modelos (y cambia el modelo pedido): se anula
        # aquí para que los brazos usen el mismo modelo. ponytail: quitar si tu ~/.claude no lo trae.
        extra = ["--settings", '{"env":{"CLAUDE_CODE_PLUGIN_DIRS":""}}']
    elif arm == "limpio":
        env["CLAUDE_CONFIG_DIR"] = str(bare_home())
        extra = []
    else:
        env["CLAUDE_CONFIG_DIR"] = str(PHOBOS_HOME)
        extra = [] if arm == "aislado" else CLAUDE_PHOBOS + (CANDIDATE if arm == "candidato" else [])
    env.update(ENV_EXTRA)
    keep = ["--session-id", session[1]] if session and session[0] == "new" else ["--resume", session[1]] if session else ["--no-session-persistence"]
    model = ["--model", model] if model else []
    return ["claude", "-p", prompt, "--output-format", "json", "--permission-mode", perm, *keep, *model, *extra, *ARGS_EXTRA], env


def claude_usage(stdout):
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
        "text": r.get("result") or "", "failed": bool(r.get("is_error")),
    }


def codex_cmd(arm, prompt, model, perm="plan", session=None):
    # Como Phobos sin carpeta propia de Codex: misma sesión (~/.codex), sin su config.toml en los brazos de Phobos.
    extra = [] if arm == "cli" else CODEX_PHOBOS + (CANDIDATE if arm == "candidato" else [])
    model = ["--model", model] if model else []
    return ["codex", "exec", "--json", "--skip-git-repo-check", "--sandbox", "read-only", *model, *extra, "--", prompt], dict(os.environ)


def codex_usage(stdout):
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
            "usd": 0, "modelos": [], "turns": tools + 1, "ms": 0, "text": text, "failed": False}


PROVIDERS = {"claude": (claude_cmd, claude_usage, "sonnet"), "codex": (codex_cmd, codex_usage, None)}
PROVIDER, SUITE = "claude", "read"


def run_once(arm, prompt, model, check, cwd=PROJECT, perm="plan", session=None):
    build, usage, _ = PROVIDERS[PROVIDER]
    cmd, env = build(arm, prompt, model, perm, session)
    t = time.time()
    p = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True, timeout=600, stdin=subprocess.DEVNULL)
    try: r = usage(p.stdout)
    except (ValueError, KeyError): return {"error": (p.stderr or p.stdout)[-300:]}
    r["ms"] = r["ms"] or int((time.time() - t) * 1000)
    r["ok"] = not r.pop("failed") and check(r.pop("text"), cwd)
    return r


def edit_once(arm, task, model):
    prompt, files, test = EDIT[task]
    with tempfile.TemporaryDirectory(prefix="bench-") as d:
        for name, body in files.items(): (Path(d) / name).write_text(body)
        # -I ignora el directorio actual: se añade a sys.path a mano para importar el módulo editado.
        test_in_dir = f"import sys; sys.path.insert(0, {d!r})\n{test}"
        ran = lambda _text, cwd: subprocess.run([sys.executable, "-I", "-c", test_in_dir], capture_output=True).returncode == 0
        return run_once(arm, prompt, model, ran, cwd=d, perm="acceptEdits")


def facts_once(arm, task, model):
    """`pytest` no está en el PATH pero `python3 -m pytest` sí; el brazo hechos lo sabe desde el primer mensaje."""
    prompt, files, check = FACTS[task]
    with tempfile.TemporaryDirectory(prefix="bench-") as d, tempfile.TemporaryDirectory(prefix="bench-bin-") as bindir:
        for name, body in files.items(): (Path(d) / name).write_text(body)
        python = shutil.which("python3", path=os.environ["PATH"])
        os.symlink(os.path.realpath(python), f"{bindir}/python3")
        # Sin los shims de mise (que traen pytest) pero con lo que hace falta para lanzar claude.
        ENV_EXTRA["PATH"] = ":".join([bindir, os.path.dirname(shutil.which("mise")), "/usr/bin", "/bin"])
        # Solo lo que la tarea necesita: editar en la carpeta temporal y correr pruebas, sin permisos abiertos.
        ARGS_EXTRA[:] = ["--allowedTools", "Bash(pytest:*),Bash(python3 -m pytest:*),Bash(python -m pytest:*),Bash(ls:*)"]
        try:
            return run_once(arm, (FACT if arm == "hechos" else "") + prompt, model, check, cwd=d, perm="acceptEdits")
        finally: ENV_EXTRA.clear(); ARGS_EXTRA.clear()


def chat_once(arm, model):
    """Una conversación entera en una sola sesión: se suman los turnos; 'por_turno' guarda la entrada de cada uno."""
    sid, total, per_turn = str(uuid.uuid4()), None, []
    for i, (prompt, check) in enumerate(CHAT):
        r = run_once(arm, prompt, model, check, session=("new" if i == 0 else "resume", sid))
        if "error" in r: return r
        per_turn.append(r["in"])
        total = r if total is None else {**r, **{k: total[k] + r[k] for k in ("in", "cw", "out", "usd", "turns", "ms")}, "ok": total["ok"] and r["ok"]}
    for home in (HOME / ".claude", PHOBOS_HOME):  # no dejar sesiones de benchmark en tu historial
        for f in (home / "projects").glob(f"*/{sid}.jsonl"): f.unlink()
    return {**total, "por_turno": per_turn}


def arms():
    if SUITE == "facts": return ("phobos", "hechos")
    return ("cli", "limpio", "phobos") + (("candidato",) if CANDIDATE else ())


def run(n, model, out, suite):
    global TASKS, SUITE
    if PROVIDER != "claude" and suite != "read": sys.exit("Las suites edit, chat y facts solo existen para Claude por ahora.")
    if PROVIDER == "claude" and not (PHOBOS_HOME / ".credentials.json").is_file():
        sys.exit(f"Inicia sesión en la carpeta de Phobos: CLAUDE_CONFIG_DIR={PHOBOS_HOME} claude, luego /login")
    if PROVIDER == "claude": isolate_phobos_home()
    SUITE = suite
    TASKS = {"read": READ, "edit": EDIT, "chat": {"conversacion_6_turnos": None}, "facts": FACTS}[suite]
    results = defaultdict(list)
    with open(out, "a") as log:
        for task in TASKS:
            for i in range(n):
                for arm in arms() if PROVIDER == "claude" else [a for a in arms() if a != "limpio"]:  # alternados para que ni la caché ni la hora favorezcan a uno
                    r = (edit_once(arm, task, model) if suite == "edit" else facts_once(arm, task, model) if suite == "facts" else chat_once(arm, model) if suite == "chat"
                         else run_once(arm, READ[task][0], model, READ[task][1]))
                    log.write(json.dumps({"provider": PROVIDER, "suite": suite, "task": task, "arm": arm, "i": i, "model": model, **r}) + "\n"); log.flush()
                    if "hit your" in r.get("text", ""): sys.exit("Se acabó la cuota de la suscripción: se detiene para no guardar corridas vacías. Reanuda cuando se reinicie.")
                    if "error" in r: print(f"! {arm}/{task}: {r['error']}", file=sys.stderr); continue
                    results[(task, arm)].append(r)
                    print(f"{task:22} {arm:9} in={r['in']:>8,} out={r['out']:>5} ${r['usd']:.4f} ok={r['ok']}", flush=True)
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
    for task in dict.fromkeys(t for t, _ in results):
        base = results.get((task, "cli")) or results.get((task, "phobos"), [])
        for arm in ("cli", "limpio", "aislado", "phobos", "hechos", "candidato"):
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
    order = ("cli", "limpio", "aislado", "phobos", "hechos", "candidato")
    for j, base in enumerate(order):
        bi, bu = totals[base]
        for arm in order[j + 1:]:
            pi, pu = totals[arm]
            if bi and pi:
                usd = f"; USD {bu:.4f} → {pu:.4f} ({(pu - bu) / bu:+.0%})" if bu else ""
                print(f"Suite {arm} frente a {base}: entrada {bi:,.0f} → {pi:,.0f} ({(pi - bi) / bi:+.0%}){usd}")
    long = [r["por_turno"] for (t, a), rs in results.items() if a == "phobos" for r in rs if "por_turno" in r]
    if long: print("Entrada por turno (phobos, última corrida):", [f"{x:,}" for x in long[-1]])


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("history")
    sub.add_parser("report").add_argument("file")
    r = sub.add_parser("run")
    r.add_argument("-n", type=int, default=3)
    r.add_argument("--suite", choices=["read", "edit", "chat", "facts"], default="read", help="read: preguntas sobre este repo; edit: arreglos verificados con pruebas; chat: 6 turnos en una sesión; facts: comando que falla y el hecho aprendido")
    r.add_argument("--provider", choices=PROVIDERS, default="claude")
    r.add_argument("--model", help="por defecto: sonnet en Claude, el del CLI en Codex")
    r.add_argument("--out", help="por defecto: bench/<proveedor>-<fecha>-<suite>.jsonl")
    r.add_argument("--candidate", default="", help='flags extra para un brazo "candidato", p. ej. "--disallowedTools Task"')
    a = ap.parse_args()
    if a.cmd == "history": history(); sys.exit()
    if a.cmd == "report": report_file(a.file); sys.exit()
    CANDIDATE, PROVIDER = shlex.split(a.candidate), a.provider
    (PROJECT / "bench").mkdir(exist_ok=True)
    out = a.out or str(PROJECT / "bench" / f"{PROVIDER}-{time.strftime('%Y-%m-%d')}-{a.suite}.jsonl")
    run(a.n, a.model or PROVIDERS[PROVIDER][2], out, a.suite)
