import Image from "next/image";

function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

export function CrewPhoto({
  name,
  photo,
  className = "size-14",
}: {
  name: string;
  photo: string | null;
  className?: string;
}) {
  if (photo) {
    return (
      <Image
        src={photo}
        alt=""
        width={160}
        height={160}
        unoptimized
        className={`shrink-0 rounded-[4px] border border-line bg-paper object-cover ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-[4px] border border-line bg-paper font-mono text-sm font-semibold text-ink-soft ${className}`}
    >
      {initials(name)}
    </span>
  );
}
