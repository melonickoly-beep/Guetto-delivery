export const saboresBeats = new Set([
  "b72a8c00-b606-43f0-a593-c516544f43a1",
  "b72a8c00-b606-43f0-a593-c516544f43a2",
  "b72a8c00-b606-43f0-a593-c516544f43a3",
]);

export function subtotalBeats(itens: { id: string; quantidade: number }[], indice: number) {
  if (!saboresBeats.has(itens[indice]?.id)) return null;
  let total = 0;
  let anteriores = 0;
  itens.forEach((item, i) => {
    if (!saboresBeats.has(item.id)) return;
    total += item.quantidade;
    if (i < indice) anteriores += item.quantidade;
  });
  if (!total) return 0;
  const centavos = Math.floor(total / 6) * 4500 + (total % 6) * 800;
  const acumulado = (n: number) => Math.round(centavos * n / total);
  return (acumulado(anteriores + itens[indice].quantidade) - acumulado(anteriores)) / 100;
}
