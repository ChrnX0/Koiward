// Imita o `ctx.storage.sql` dos Durable Objects usando o SQLite que já vem no Node.
// Assim os testes rodam o mesmo SQL que vai rodar na Cloudflare, sem instalar nada.
//
// No Durable Object, `sql.exec(consulta, ...valores)` devolve um cursor com
// `.toArray()` e `.one()`. Aqui fazemos a mesma coisa por cima do `node:sqlite`.

import { DatabaseSync } from "node:sqlite";

export function criarSqlDeTeste() {
  const db = new DatabaseSync(":memory:");
  let linhasEscritas = 0; // para os testes conferirem o gasto da cota grátis

  return {
    exec(consulta, ...valores) {
      // Várias instruções de uma vez (ex.: CREATE TABLE ...; CREATE INDEX ...)
      // só podem ir sem valores, igual na Cloudflare.
      const varias = consulta.split(";").filter((s) => s.trim()).length > 1;
      if (varias) {
        if (valores.length) throw new Error("várias instruções não aceitam valores");
        db.exec(consulta);
        return cursor([]);
      }
      const st = db.prepare(consulta);
      const leitura = /^\s*(SELECT|WITH|PRAGMA)/i.test(consulta) || /RETURNING/i.test(consulta);
      if (leitura) {
        const linhas = st.all(...valores);
        if (/RETURNING/i.test(consulta)) linhasEscritas += linhas.length;
        return cursor(linhas);
      }
      const r = st.run(...valores);
      linhasEscritas += Number(r.changes);
      return cursor([]);
    },
    get linhasEscritas() {
      return linhasEscritas;
    },
  };
}

function cursor(linhas) {
  // Converte objetos sem protótipo do node:sqlite em objetos comuns.
  const lista = linhas.map((l) => ({ ...l }));
  return {
    toArray: () => lista,
    one: () => {
      if (lista.length !== 1) throw new Error(`esperava 1 linha, veio ${lista.length}`);
      return lista[0];
    },
    [Symbol.iterator]: () => lista[Symbol.iterator](),
  };
}
