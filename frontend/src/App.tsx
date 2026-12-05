import { LineageCanvas } from "./lineage/LineageCanvas";

export default function App() {
  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <h1>BI Tools lineage spike</h1>
          <p>React Flow + ELK.js layout prototype</p>
        </div>
        <span className="app-badge">spike</span>
      </header>
      <main className="app-canvas">
        <LineageCanvas />
      </main>
    </div>
  );
}
