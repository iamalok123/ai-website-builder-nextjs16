import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-black text-white p-4 text-center selection:bg-orange-500/30">
      <h1 className="text-7xl font-extrabold bg-linear-to-r from-amber-300 via-orange-400 to-orange-600 bg-clip-text text-transparent mb-4">
        404
      </h1>
      <h2 className="text-2xl font-bold text-white mb-2">Page Not Found</h2>
      <p className="text-sm text-zinc-400 mb-6 max-w-md">
        The page you are looking for does not exist or has been moved.
      </p>
      <Link
        href="/"
        className="px-6 py-2.5 rounded-xl bg-linear-to-r from-amber-500 via-orange-500 to-red-500 text-white text-sm font-semibold shadow-lg shadow-orange-500/25 hover:brightness-110 transition-all"
      >
        Return Home
      </Link>
    </div>
  );
}
