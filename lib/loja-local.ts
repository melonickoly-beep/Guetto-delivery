export const origem = "https://guettodelivery.com.br";
export const instagram = "https://www.instagram.com/guetto.tabacaria/";
export const mapa = "https://share.google/yohBwgZriRO6w4SWp";

export function slugCategoria(nome: string) {
  return nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export const linkCategoria = (nome: string) => "/cardapio/" + slugCategoria(nome);

export function categoriasPublicas(
  categorias: { id: string; nome: string }[],
  produtos: { categoria_id: string | null }[]
) {
  const ids = new Set(produtos.map(p => p.categoria_id));
  return categorias.filter(c => ids.has(c.id) && slugCategoria(c.nome));
}

export const loja = {
  "@context": "https://schema.org",
  "@type": "Store",
  "@id": origem + "/#loja",
  name: "Guetto Tabacaria e Distribuidora de Bebidas",
  alternateName: "Guetto Delivery",
  url: origem + "/",
  logo: origem + "/images/logo.png",
  image: origem + "/og-guetto-delivery.png",
  hasMap: mapa,
  sameAs: [instagram],
  address: {
    "@type": "PostalAddress",
    streetAddress: "Rua Guilherme de Almeida, 566",
    addressLocality: "Paranacity",
    addressRegion: "PR",
    postalCode: "87660-000",
    addressCountry: "BR",
  },
  areaServed: ["Paranacity", "Vila Rural", "Cruzeiro do Sul"],
};
