import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[50vh] w-full max-w-md flex-col items-start gap-4 px-6 py-16">
      <h1 className="font-display text-3xl font-semibold">Page not found</h1>
      <p className="text-ink-soft">That record or page does not exist.</p>
      <Link href="/" className="btn btn-primary">
        Go to your home screen
      </Link>
    </main>
  );
}
