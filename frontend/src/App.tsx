import { SimulationPanel } from "@/components/SimulationPanel";
import "./index.css";

export function App() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-[1800px] p-4 sm:p-6">
      <SimulationPanel dashboard={window.location.pathname.replace(/\/+$/, "") === "/dashboard"} />
    </main>
  );
}

export default App;
