import FundamentalsPlayer from "@/components/fundamentals-player";

export const metadata = { title: "Fundamentals — Blunder Club" };

export default function FundamentalsPage() {
  return (
    <div>
      <h1 className="mb-3 text-lg md:mb-6 md:text-2xl">Fundamentals</h1>
      <FundamentalsPlayer />
    </div>
  );
}
