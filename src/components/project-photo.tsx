import Image from "next/image";

export function ProjectPhoto({
  code,
  photo,
  className = "h-28 w-full border-b",
}: {
  code: string;
  photo: string | null;
  className?: string;
}) {
  if (photo) {
    return (
      <Image
        src={photo}
        alt=""
        width={640}
        height={320}
        unoptimized
        className={`shrink-0 border-line bg-paper object-cover ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center border-line bg-paper font-mono text-xs font-semibold tracking-[0.14em] text-ink-soft ${className}`}
    >
      {code}
    </span>
  );
}
