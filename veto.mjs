// Veto pelo Telegram: quem aperta "Tirar da fila" na prévia tira o corte antes de ele sair (aprovado vira false).
// Roda a cada rodada do publicar, antes de publicar. Sem TELEGRAM_TOKEN, não faz nada.
// Também lê os botões do @cortesdosimonetti (fila_cds.json). Desde 17/12/2026 igual à fábrica: o corte entra aprovado
// e sai sozinho, a não ser que o Matheus toque em Tirar.
//   cds:n:<id> tira da fila · cds:c:<id> mantém e manda convite de collab pro @simonettianalises · cds:s:<id> volta pra fila
// Este é o único leitor do bot: dois robôs lendo o mesmo bot disputam os cliques.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const T = process.env.TELEGRAM_TOKEN, CHAT = String(process.env.TELEGRAM_CHAT || "");
if (!T) { console.log("veto: sem Telegram configurado"); process.exit(0); }
const api = async (m, p = {}) => (await fetch(`https://api.telegram.org/bot${T}/${m}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) })).json();

const up = (await api("getUpdates", { allowed_updates: ["callback_query"], timeout: 0 })).result || [];
const fila = JSON.parse(readFileSync("fila.json", "utf8"));
const lista = Array.isArray(fila) ? fila : Object.values(fila).find(Array.isArray);
const publicados = JSON.parse(readFileSync("publicados.json", "utf8"));
const ler = (f, pad) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : pad);
const filaCds = ler("fila_cds.json", []), pubCds = ler("publicados_cds.json", {});
let mudouCds = false;
const SLOTS_UTC = [0, 12, 15, 21]; // 21h, 9h, 12h e 18h de Brasília (horários em que o relógio acorda o publicar)
function proximoSlot(item) {
  // se o horário sugerido ainda está 20 min à frente e livre, mantém; senão, o próximo 9h/12h/18h/21h livre
  const ocupados = new Set(filaCds.filter((x) => x !== item && x.aprovado && !pubCds[x.id]).map((x) => x.quando));
  const ok = (t) => t > Date.now() + 20 * 60000 && !ocupados.has(new Date(t).toISOString());
  if (ok(Date.parse(item.quando))) return item.quando;
  for (let d = 0; d < 30; d++) for (const h of SLOTS_UTC) {
    const t = new Date(); t.setUTCHours(h, 0, 0, 0); t.setUTCDate(t.getUTCDate() + d);
    if (ok(t.getTime())) return t.toISOString();
  }
  return item.quando;
}
const brt = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
let mudou = false, ultimo = 0;
for (const u of up) {
  ultimo = Math.max(ultimo, u.update_id);
  const q = u.callback_query;
  if (!q || String(q.message?.chat?.id) !== CHAT) continue; // só o dono da conversa decide
  if (q.data?.startsWith("cds:")) {
    const [, acao, cid] = q.data.split(":"), item = filaCds.find((x) => x.id === cid);
    let resposta;
    if (!item) resposta = "Não achei esse corte na fila do @cortesdosimonetti.";
    else if (pubCds[cid]?.status === "ok") resposta = "Esse já saiu no Instagram.";
    else if (acao === "n") { Object.assign(item, { aprovado: false, recusado: new Date().toISOString() }); delete item.collab; resposta = "❌ Tirado da fila. Não vai sair."; }
    else {
      Object.assign(item, { aprovado: true, aprovado_em: new Date().toISOString(), quando: proximoSlot(item) });
      delete item.recusado;
      if (acao === "c") item.collab = ["simonettianalises"]; else delete item.collab;
      resposta = `✅ Aprovado${acao === "c" ? " em collab com @simonettianalises" : ""}. Sai ${brt(item.quando)}.`;
    }
    if (item) mudouCds = true;
    await api("answerCallbackQuery", { callback_query_id: q.id, text: resposta });
    await api("editMessageCaption", { chat_id: q.message.chat.id, message_id: q.message.message_id, caption: `${resposta}\n\n${q.message.caption || ""}`.slice(0, 1000), reply_markup: q.message.reply_markup });
    console.log("cds:", cid, resposta);
    continue;
  }
  if (!q.data?.startsWith("tirar:")) continue;
  const cid = q.data.slice(6), item = lista.find((x) => x.id === cid);
  let resposta;
  if (!item) resposta = "Não achei esse corte na fila.";
  else if (publicados[cid]) resposta = "Esse já saiu no Instagram.";
  else { item.aprovado = false; item.vetado = new Date().toISOString(); mudou = true; resposta = "Tirado da fila. Não vai sair."; }
  await api("answerCallbackQuery", { callback_query_id: q.id, text: resposta });
  await api("editMessageCaption", { chat_id: q.message.chat.id, message_id: q.message.message_id, caption: `${resposta}\n\n${q.message.caption || ""}`.slice(0, 1000) });
  console.log("veto:", cid, resposta);
}
if (ultimo) await api("getUpdates", { offset: ultimo + 1, timeout: 0 }); // confirma o que já foi lido
if (mudou) writeFileSync("fila.json", JSON.stringify(fila, null, 1) + "\n");
if (mudouCds) writeFileSync("fila_cds.json", JSON.stringify(filaCds, null, 1) + "\n");
console.log("veto: lido", up.length, mudou ? "· fila alterada" : "");
