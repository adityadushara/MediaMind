import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/", "/about"],
      disallow: ["/dashboard", "/library", "/capture", "/review", "/sources", "/intelligence", "/news", "/automations", "/settings", "/api/"],
    },
  };
}
