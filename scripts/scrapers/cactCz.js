import { PDFParse } from 'pdf-parse';
import { fetchText, fetchArrayBuffer, sleep } from './httpClient.js';

export const id = 'cact-cz';
export const name = 'Cact.cz (Chrudimský kaktusář)';
const BASE_URL = 'https://www.cact.cz';
const CATALOG_PAGE = `${BASE_URL}/semena-seeds-prodej-a15`;

// カタログ番号(例: "80.00", "6749.51")で始まる行を商品1件として扱う。
const PRODUCT_LINE_RE = /^(\d+(?:\.\d+)?)\s+(.*)$/;
// 価格は "22,-" のようにチェコ式(通貨記号なしのコンマ・ハイフン表記、CZK)で末尾に付く。
const PRICE_RE = /(\d+(?:[.,]\d+)?)\s*,-\s*$/;

const USER_AGENT = 'cactus-db-research/0.1 (+personal non-commercial cactus conservation database project)';
const CATALOG_DIR = `${BASE_URL}/files/dokumenty`;
// 版番号が途中で抜けていても取りこぼさないよう、連続でこの数だけ見つからなければ打ち切る。
const MAX_MISSES_IN_A_ROW = 2;
const MAX_VERSION = 30;

function findPdfUrlInPage(html) {
  // ページには「現行カタログ」と「発注不可の過去アーカイブ」の2種類のPDFが
  // 混在しうるため、"アーカイブ"表記の無い最初のリンクを現行カタログとみなす。
  const match = html.match(/href="([^"]+?\.pdf)"/i);
  return match ? new URL(match[1], BASE_URL).toString() : null;
}

/**
 * このサーバーは存在しないファイルにも HTTP 200 で HTML を返すため、
 * ステータスだけでなく Content-Type が PDF かどうかで存在を判定する。
 */
async function pdfExists(url) {
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(20000),
    });
    await sleep(300);
    return res.ok && /application\/pdf/i.test(res.headers.get('content-type') ?? '');
  } catch {
    return false;
  }
}

/**
 * ページのリンクが無い場合の予備手段。カタログは
 * /files/dokumenty/{季}/katalog-{季}_v{版}.pdf という名前で置かれ、秋に翌年の季のものが出る
 * (例: 2026年9月に katalog-2027_v1.pdf)。新しい季から順に、存在する最も大きい版を探す。
 * @param {{ now?: Date, exists?: (url: string) => Promise<boolean> }} [options]
 * @returns {Promise<string|null>}
 */
export async function findLatestCatalogUrl({ now = new Date(), exists = pdfExists } = {}) {
  const year = now.getFullYear();
  for (const season of [year + 1, year]) {
    let latest = null;
    let misses = 0;
    for (let v = 1; v <= MAX_VERSION && misses < MAX_MISSES_IN_A_ROW; v++) {
      const url = `${CATALOG_DIR}/${season}/katalog-${season}_v${v}.pdf`;
      if (await exists(url)) {
        latest = url;
        misses = 0;
      } else {
        misses++;
      }
    }
    if (latest) return latest;
  }
  return null;
}

async function findPdfUrl() {
  const html = await fetchText(CATALOG_PAGE);
  const fromPage = findPdfUrlInPage(html);
  if (fromPage) return fromPage;

  // 2026年11月頃からページ上の「KATALOG SEMEN(.pdf)」の文字にリンクが付いていない
  // (ファイル自体はサーバーに残っている)ため、ファイル名を推測して探す。
  const guessed = await findLatestCatalogUrl();
  if (!guessed) throw new Error('カタログPDFのリンクが見つかりませんでした(ファイル名の推測でも見つからず)');
  return guessed;
}

/**
 * 見出し行(属名。旧属名がある場合は"GYMNOCACTUS (TURBINICARPUS)"のように
 * 括弧付きで併記される)かどうかを判定する。
 * 商品行は必ず数字(カタログ番号)で始まるため、数字で始まらずアルファベットを含み、
 * かつ全て大文字である行を見出しとみなせば商品行と衝突しない。
 */
function isGenusHeaderLine(line) {
  return /[A-ZÁ-ŽČĎĚŇŘŠŤŮŽ]/.test(line) && line === line.toUpperCase();
}

export async function scrape() {
  const pdfUrl = await findPdfUrl();
  const buffer = await fetchArrayBuffer(pdfUrl);

  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  const result = await parser.getText();
  await parser.destroy();

  const lines = result.text.split('\n').map((l) => l.trim()).filter(Boolean);

  const items = [];
  let currentGenus = null;

  for (const line of lines) {
    if (isGenusHeaderLine(line)) {
      // 括弧内の旧属名/別名部分は除去し、見出しの主属名だけを残す
      // (旧属名自体は種小名と一緒にspecies_synonymへ既に登録済みのため、
      //  マッチング精度としてはどちらの属名を使っても差はない)。
      currentGenus = line.replace(/\(.*?\)/g, '').trim();
      continue;
    }
    if (!currentGenus) continue; // カタログ本文が始まる前の説明文中の行は無視

    const match = PRODUCT_LINE_RE.exec(line);
    if (!match) continue;

    const [, code, description] = match;
    const priceMatch = description.match(PRICE_RE);
    const price = priceMatch ? Number(priceMatch[1].replace(',', '.')) : null;
    const productName = `${currentGenus} ${description}`.replace(/\s+/g, ' ').trim();

    items.push({
      productName,
      matchText: productName,
      price,
      currency: 'CZK',
      inStock: null, // 在庫数量ではなく容量(粒数)表記のため在庫有無は不明として扱う
      productUrl: `${pdfUrl}#${code}`,
      imageUrl: null,
      rawData: { code },
    });
  }

  return items;
}
