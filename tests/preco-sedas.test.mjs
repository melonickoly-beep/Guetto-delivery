import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const { outputText } = ts.transpileModule(readFileSync("lib/preco-sedas.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { subtotalSedaZomo, sedasPorTrio } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
test("Sedas misturam modelos e excluem Alfalfa", () => {
  for (const [quantidades, esperado] of [[[2],8],[[3],10],[[1,1,1],10],[[2,1],10],[[1,2,1],14],[[2,2,2],20]]) {
    const itens = quantidades.map((quantidade,i) => ({id:[...sedasPorTrio][i], quantidade}));
    itens.splice(1,0,{id:"66c589e3-ce5f-4b43-9186-e1604f92b998",quantidade:6});
    assert.equal(subtotalSedaZomo(itens,1),null);
    assert.equal(itens.reduce((s,_,i)=>s+Math.round(subtotalSedaZomo(itens,i)*100),0),esperado*100);
  }
});
