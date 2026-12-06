import { Users } from "lucide-react";

export function Participants({ names }: { names: string[] | null | undefined }) {
  if (names === undefined) return null;
  return (
    <section aria-label="Deltagare" className="mx-auto my-3 rounded-lg bg-black/30 px-3 py-2 text-left text-white">
      <div className="flex items-center gap-2 text-sm font-semibold" role="status">
        <Users size={16} aria-hidden="true" />
        {names === null ? "Återansluter…" : names.length + (names.length === 1 ? " ansluten" : " anslutna")}
      </div>
      {names && names.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {names.map((name, i) => <li key={i} className="break-all">{name}</li>)}
        </ul>
      )}
    </section>
  );
}
