export const sedasPorTrio = new Set([
  "16348479-4d48-422f-ad2d-44850c40e5c5",
  "d45c4961-e408-4f9f-a273-f5aaf2525724",
  "aefc0353-7534-45fd-9db5-1a53786f663d",
]);

export function subtotalSedaZomo(itens: { id: string; quantidade: number }[], indice: number) {
  if (!sedasPorTrio.has(itens[indice]?.id)) return null;
  let total = 0;
  let anteriores = 0;
  itens.forEach((item, i) => {
    if (!sedasPorTrio.has(item.id)) return;
    total += item.quantidade;
    if (i < indice) anteriores += item.quantidade;
  });
  if (!total) return 0;
  const centavos = Math.floor(total / 3) * 1000 + (total % 3) * 400;
  const acumulado = (n: number) => Math.round(centavos * n / total);
  return (acumulado(anteriores + itens[indice].quantidade) - acumulado(anteriores)) / 100;
}
