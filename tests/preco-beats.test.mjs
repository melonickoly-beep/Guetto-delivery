import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

const { outputText } = ts.transpileModule(readFileSync("lib/preco-beats.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { subtotalBeats, saboresBeats } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
test("Beats soma sabores, preserva avulsas e ignora outras bebidas", () => {
  for (const [quantidades, esperado] of [[[5],40],[[6],45],[[1,2,3],45],[[3,4],53],[[4,4,4],90],[[10,10,10],225]]) {
    const itens = quantidades.map((quantidade,i) => ({id:[...saboresBeats][i], quantidade}));
    itens.splice(1,0,{id:"outra",quantidade:6});
    assert.equal(subtotalBeats(itens,1),null);
    assert.equal(itens.reduce((s,_,i)=>s+Math.round(subtotalBeats(itens,i)*100),0),esperado*100);
  }
});
