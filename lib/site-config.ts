// Altere para false somente quando a loja estiver pronta para receber pedidos.
export const SITE_EM_MANUTENCAO = false;

export const INICIO_MANUTENCAO = Date.parse("2026-09-30T21:00:00-03:00");
export const FIM_MANUTENCAO = Date.parse("2026-10-01T10:00:00-03:00");

export function siteEmManutencao(agora = Date.now()) {
  return SITE_EM_MANUTENCAO || (agora >= INICIO_MANUTENCAO && agora < FIM_MANUTENCAO);
}

export function horarioAberturaDoDia(configurado: string, agora = Date.now()) {
  return agora >= Date.parse("2026-10-01T00:00:00-03:00") &&
    agora < Date.parse("2026-10-02T00:00:00-03:00") ? "10:00" : configurado;
}

const INICIO_ABERTURA_DEZEMBRO = "2026-12-01";
const INICIO_JANEIRO_2027 = "2027-01-01";

export function normalizarDiasSemEntrega(valor: unknown): string[] {
  let datas: unknown = valor;

  if (typeof valor === "string") {
    try {
      datas = JSON.parse(valor);
    } catch {
      return [];
    }
  }

  if (!Array.isArray(datas)) return [];

  return Array.from(
    new Set(
      datas.filter(
        (data): data is string =>
          typeof data === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(data) &&
          !Number.isNaN(Date.parse(`${data}T00:00:00.000Z`)) &&
          new Date(`${data}T00:00:00.000Z`).toISOString().slice(0, 10) === data
      )
    )
  ).sort();
}

export function dataAtualEmSaoPaulo(agora = new Date()) {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(agora);
  const ano = partes.find((parte) => parte.type === "year")?.value ?? "";
  const mes = partes.find((parte) => parte.type === "month")?.value ?? "";
  const dia = partes.find((parte) => parte.type === "day")?.value ?? "";

  return `${ano}-${mes}-${dia}`;
}

export function diaSemEntrega(agora: Date, diasManuais: string[] = []) {
  const hoje = dataAtualEmSaoPaulo(agora);

  if (normalizarDiasSemEntrega(diasManuais).includes(hoje)) return true;

  const tercaFeira =
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      weekday: "short",
    }).format(agora) === "Tue";
  const dezembroComDelivery =
    hoje >= INICIO_ABERTURA_DEZEMBRO && hoje < INICIO_JANEIRO_2027;

  return tercaFeira && !dezembroComDelivery;
}
