import type { MetadataRoute } from "next";
import { origem } from "@/lib/loja-local";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/admin", "/api/", "/acompanhar/", "/historico", "/login"] },
    sitemap: origem + "/sitemap.xml",
  };
}
