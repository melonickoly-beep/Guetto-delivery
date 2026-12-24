import type { MetadataRoute } from "next";
import { categoriasPublicas, linkCategoria, origem } from "@/lib/loja-local";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [categorias, produtos] = await Promise.all([
    supabase.from("categorias").select("id,nome").order("nome"),
    supabase.from("produtos").select("categoria_id").eq("disponivel", true),
  ]);
  if (categorias.error || produtos.error) throw new Error("Catálogo temporariamente indisponível");
  return [
    { url: origem + "/" },
    ...categoriasPublicas(categorias.data, produtos.data).map(c => ({ url: origem + linkCategoria(c.nome) })),
  ];
}
