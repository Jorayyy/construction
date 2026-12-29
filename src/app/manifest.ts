import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CEBU MEGASTRESS POST-TENSIONING, INC.",
    short_name: "Megastress",
    description: "Attendance punches, payroll, and site records for the construction crew.",
    start_url: "/kiosk",
    display: "standalone",
    background_color: "#eef0ec",
    theme_color: "#11212d",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
