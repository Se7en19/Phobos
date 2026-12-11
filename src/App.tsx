import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import Spike from "./spike/Spike";

export default function App() {
  const [name, setName] = useState("…");
  useEffect(() => {
    invoke<string>("ping").then(setName);
  }, []);
  return (
    <>
      <h1 style={{ margin: 0, padding: 24, fontSize: 20 }}>{name}</h1>
      <Spike />
    </>
  );
}
