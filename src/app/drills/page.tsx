import DrillPlayer from "@/components/drill-player";

export const metadata = { title: "Drills — Blunder Club" };

export default function DrillsPage() {
  return (
    <div>
      <h1 className="mb-3 text-lg md:mb-6 md:text-2xl">Drills</h1>
      <DrillPlayer />
    </div>
  );
}
