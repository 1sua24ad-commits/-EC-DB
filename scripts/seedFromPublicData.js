import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { openDb } from './db.js';

// GitHub Actions など、元CSV(data/source/)やローカルの data/cactus.db が無い環境で
// スクレイピングを回すための初期化スクリプト。
// 公開済みの public-data/species_master.json には保護種マスター(id・学名・CITES/IUCN区分)と
// シノニムが全て入っているので、そこから species_master / species_synonym を復元する。
// id をそのまま引き継ぐため、export し直しても公開JSONの id は変わらない。
//
// 既に species_master に行がある DB(ローカルPCの cactus.db など)には何もしない。

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const JSON_PATH = path.join(__dirname, '..', 'public-data', 'species_master.json');

function main() {
  if (!existsSync(JSON_PATH)) {
    throw new Error(`${JSON_PATH} が見つかりません`);
  }

  const db = openDb();
  const { count } = db.prepare('SELECT COUNT(*) AS count FROM species_master').get();
  if (count > 0) {
    console.log(`species_master に既に${count}件あるため、公開JSONからの復元はスキップします`);
    db.close();
    return;
  }

  const species = JSON.parse(readFileSync(JSON_PATH, 'utf8'));
  if (!Array.isArray(species) || species.length === 0) {
    throw new Error('公開JSONに種データがありません');
  }

  const insertSpecies = db.prepare(`
    INSERT INTO species_master
      (id, scientific_name, genus, species, subspecies, rank, cites_appendix, iucn_category, source)
    VALUES (@id, @scientificName, @genus, @species, @subspecies, @rank, @citesAppendix, @iucnCategory, @source)
  `);
  const insertSynonym = db.prepare(
    'INSERT OR IGNORE INTO species_synonym (species_id, synonym) VALUES (?, ?)',
  );

  let synonymCount = 0;
  db.transaction(() => {
    for (const s of species) {
      // 公開JSONには subspecies 列が無いので、亜種は学名の3語目以降から復元する
      const subspecies = s.rank === 'SUBSPECIES'
        ? s.scientificName.split(/\s+/).slice(2).join(' ') || null
        : null;
      insertSpecies.run({
        id: s.id,
        scientificName: s.scientificName,
        genus: s.genus,
        species: s.species ?? null,
        subspecies,
        rank: s.rank,
        citesAppendix: s.citesAppendix ?? null,
        iucnCategory: s.iucnCategory ?? null,
        source: s.source,
      });
      for (const synonym of s.synonyms ?? []) {
        insertSynonym.run(s.id, synonym);
        synonymCount++;
      }
    }
  })();

  console.log(`公開JSONから復元: 種${species.length}件、シノニム${synonymCount}件`);
  db.close();
}

main();
