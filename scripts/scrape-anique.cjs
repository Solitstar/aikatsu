/**
 * 抓取 shop.anique.jp 的「アイカツ」系列商品，生成可人工确认的草稿 JSON。
 *
 * 用法:
 *   node scripts/scrape-anique.cjs                        # 只抓取，图片保留 Shopify CDN 直链
 *   node scripts/scrape-anique.cjs --limit 3              # 只抓前 3 个商品
 *   node scripts/scrape-anique.cjs --save-images          # 把图片统一处理成 480×480 居中 WebP，存到 drafts/images
 *   node scripts/scrape-anique.cjs --upload               # 处理图片并上传到图床（需环境变量）
 *
 * 上传图床需要的环境变量（不要把 token 写进任何文件或命令行）:
 *   HELIAR_TOKEN      图床 API token
 *   HELIAR_ALBUM_ID   目标相册 ID
 *
 * 输出: drafts/anique-aikatsu-<时间戳>.json，确认后再手工合并进 src/data/items.js。
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const COLLECTION = 'https://shop.anique.jp/collections/aikatsu';
const UPLOAD_API = 'https://imgbed.heliar.top/api/upload';
const OUT_DIR = path.join(__dirname, '..', 'drafts');

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : def;
};
const hasFlag = (name) => process.argv.includes(`--${name}`);

// ---- 词典：日文 → 项目里使用的中文写法 ----
const TYPE_MAP = {
  缶バッジ: '徽章',
  アクリルスタンド: '立牌',
  アクリルキーホルダー: '挂件',
  アクリルブロック: '亚克力砖',
  色紙: '色纸',
  ポストカード: '明信片',
  クリアファイル: '文具',
  トートバッグ: '服饰',
  ランチョンマット: '餐垫',
  ステッカー: '贴纸',
  アクリルコースター: '杯垫',
  タオル: '生活',
  Tシャツ: '服饰',
  マグカップ: '生活',
};

// tags 里的假名 → 中文角色名（与 src/data/characters.js 保持一致）
const CHAR_MAP = {
  ゆめ: '虹野梦',
  ローラ: '樱庭劳拉',
  小春: '七仓小春',
  ひめ: '白鸟姬',
  ゆず: '二阶堂柚子',
  リリィ: '白银莉莉',
  あこ: '早乙女亚子',
  まひる: '香澄真昼',
  あいね: '友希爱音',
  みお: '凑美绪',
  舞花: '珠树舞花',
  エマ: '艾玛',
  リサ: '丽莎',
  わか: '春风若叶',
  あすか: '明日香未来',
  えま: '艾玛',
  みらい: '未来',
};

// 版本/主题（【...ver.】）日文 → 中文
const VERSION_MAP = {
  'カラフルチェックver.': '彩色格纹ver.',
};

// 商品名里的日文词 → 中文
const NAME_MAP = [
  ['トレーディング', ''],
  ['ホログラム', '全息'],
  ['オーロラ', '极光'],
  ['ミニアクリルブロック', '迷你亚克力砖'],
  ['アクリルブロック', '亚克力砖'],
  ['アクリルキーホルダー', '亚克力挂件'],
  ['アクリルスタンド', '亚克力立牌'],
  ['クリアミニ色紙', '透明迷你色纸'],
  ['ミニ色紙', '迷你色纸'],
  ['色紙', '色纸'],
  ['ステッカー', '贴纸'],
  ['アクリルコースター', '亚克力杯垫'],
  ['ポストカード', '明信片'],
  ['クリアファイル', '透明文件夹'],
  ['ミニトート', '迷你帆布袋'],
  ['トートバッグ', '帆布袋'],
  ['ランチョンマット', '餐垫'],
  ['缶バッジ', '徽章'],
];

const MATERIAL_MAP = [
  ['ブリキ', '马口铁'],
  ['紙', '纸'],
  ['綿', '棉'],
  ['合皮', '合成皮革'],
  ['ポリエステル', '聚酯纤维'],
  ['ナイロン', '尼龙'],
  ['アクリル', '亚克力'],
];

const fmtPrice = (n) => Number(n).toLocaleString('ja-JP');

const fetchJson = async (url) => {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; aikatsu-catalog/1.0)' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
  return res.json();
};

const fetchProducts = async (limit) => {
  const all = [];
  for (let page = 1; page <= 20; page++) {
    const data = await fetchJson(`${COLLECTION}/products.json?limit=250&page=${page}`);
    const list = data.products || [];
    all.push(...list);
    if (list.length < 250) break;
    if (limit && all.length >= limit) break;
  }
  return limit ? all.slice(0, limit) : all;
};

const clean = (s) => String(s || '').replace(/[\s　]+/g, ' ').trim();

const translateVersion = (tag) => {
  if (!tag) return '';
  const key = clean(tag).replace(/^【|】$/g, '');
  return VERSION_MAP[key] || key;
};

const translateName = (title) => {
  let t = clean(title);
  // 去掉『作品名』与【版本】、(全N種) 等修饰，只留商品本体
  let version = '';
  t = t.replace(/『[^』]*』/g, (m) => { return ''; });
  t = t.replace(/【([^】]*)】/g, (m, inner) => { version = inner; return ''; });
  t = t.replace(/[（(]全\d+種[）)]/g, '');
  for (const [jp, cn] of NAME_MAP) t = t.split(jp).join(cn);
  const versionCn = translateVersion(version);
  const body = clean(t);
  return clean(`${versionCn} ${body}`);
};

const translateMaterial = (raw) => {
  let s = clean(raw).replace(/[・･]/g, '・');
  for (const [jp, cn] of MATERIAL_MAP) s = s.split(jp).join(cn);
  return s;
};

const normalizeSizePart = (text) => {
  let s = clean(text)
    .replace(/[（(]約[)）]/g, '约')
    .replace(/\*/g, '×')
    .replace(/ｍｍ/g, 'mm')
    .replace(/[：:]\s*/g, ' ');
  if (/\d/.test(s) && !s.includes('约') && !/^[A-Z]\d+$/.test(s)) {
    s = s.replace(/^([^\dWHD]*)(?=[WHD]?\d)/, '$1约');
  }
  return s;
};

const normalizeSize = (raw) => {
  const s = clean(raw);
  if (!s) return '';
  // 立牌一类会写「本体：… 台座：…」，拆成两行更易读
  return s
    .replace(/(本体|台座|全体)[：:]/g, '|$1 ')
    .split('|')
    .map(normalizeSizePart)
    .filter(Boolean)
    .join('\n');
};

const buildPrice = (variants) => {
  const list = (variants || []).filter(Boolean);
  if (!list.length) return '';
  // 所有规格同价（如按角色购买）时只显示一个价格
  if (list.every((v) => v.price === list[0].price)) return `${fmtPrice(list[0].price)}円(含税)`;
  return list.map((v) => {
    const label = v.title === '1パック' ? '盲抽' : v.title === '1BOX' ? '抱盒' : v.title;
    return `[${label}]${fmtPrice(v.price)}円(含税)`;
  }).join('\n');
};

// body_html 里字段形如 【サイズ】<br>本体：…<br>【素材】…，先转纯文本再按【】切段
const extractField = (html, label) => {
  const plain = String(html || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  const m = new RegExp(`【${label}】([^【]+)`).exec(plain);
  return m ? clean(m[1]) : '';
};

// body_html 里的角色顺序：全6種：ゆめ / ローラ / 小春 … 按出现位置排序
const charactersFromBody = (html) => {
  const firstBlock = String(html || '').split('---')[0].replace(/<[^>]+>/g, ' ');
  return Object.keys(CHAR_MAP)
    .map((kana) => ({ kana, index: firstBlock.indexOf(kana) }))
    .filter((x) => x.index >= 0)
    .sort((a, b) => a.index - b.index)
    .map((x) => CHAR_MAP[x.kana]);
};

const sortedImages = (p) => [...(p.images || [])].sort((a, b) => a.position - b.position);

const buildRecords = (p) => {
  const tags = (p.tags || []).filter((t) => !t.startsWith('__') && t !== '公開商品');
  const unknownTags = tags.filter((t) => !CHAR_MAP[t]);
  const versionTag = /【([^】]*)】/.exec(p.title)?.[1] || '';
  const kindCount = /[（(]全(\d+)種[）)]/.exec(p.title)?.[1] || '';
  const images = sortedImages(p);
  const urls = images.map((img) => img.src);

  const base = {
    name: translateName(p.title),
    productSeries: translateVersion(versionTag) || 'アイカツスターズ！',
    subtitle: clean(p.title),
    type: TYPE_MAP[p.product_type] || '其他',
    size: normalizeSize(extractField(p.body_html, 'サイズ')),
    material: translateMaterial(extractField(p.body_html, '素材')),
    remark: [kindCount ? `共${kindCount}种` : '', p.published_at ? `${p.published_at.slice(0, 10)} 发售` : '']
      .filter(Boolean).join('；'),
    source: { id: p.id, handle: p.handle, url: `https://shop.anique.jp/products/${p.handle}` },
  };

  // 1. 角色可选商品（立牌/贴纸/杯垫/明信片）：variant 标题就是角色，且带对应图片
  const charVariants = (p.variants || []).filter((v) => CHAR_MAP[v.title]);
  if (charVariants.length && charVariants.every((v) => v.featured_image)) {
    return charVariants.map((v) => {
      const src = images.find((img) => img.position === v.featured_image.position)?.src;
      return {
        ...base,
        character: CHAR_MAP[v.title],
        price: `${fmtPrice(v.price)}円(含税)`,
        image: src || '',
        images: src ? [{ url: src }] : [],
      };
    });
  }

  // 2. 盲抽/抱盒商品：图片顺序为「合影 + 各款式」，角色顺序取自正文
  // 只有标了「全N種」或按角色售卖的商品才拆分，文件夹/帆布袋这类单一商品保持一条
  const shouldSplit = Boolean(kindCount) || charVariants.length > 0;
  const charList = shouldSplit ? [...new Set(
    charVariants.length
      ? charVariants.map((v) => CHAR_MAP[v.title])
      : [...charactersFromBody(p.body_html), ...tags.map((t) => CHAR_MAP[t]).filter(Boolean)],
  )] : [];
  if (charList.length) {
    const designs = urls.slice(1); // 第一张通常是合影
    const per = Math.max(1, Math.ceil(designs.length / charList.length));
    // 盲抽商品图片没有角色标注，只能按「合影之后按角色顺序排列」推测，全部标记待核对
    const uncertain = designs.length !== charList.length || p.variants.some((v) => !CHAR_MAP[v.title]);
    return charList.map((character, i) => {
      const assigned = designs.slice(i * per, (i + 1) * per);
      return {
        ...base,
        character,
        price: buildPrice(p.variants),
        image: assigned[0] || urls[0] || '',
        images: assigned.map((url) => ({ url })),
        ...(uncertain ? { _imageUncertain: true } : {}),
      };
    });
  }

  // 3. 没有角色信息（文件夹/帆布袋/餐垫）：保持单条
  return [{
    ...base,
    character: unknownTags.join('，'),
    price: buildPrice(p.variants),
    image: urls[0] || '',
    images: urls.map((url) => ({ url })),
  }];
};

// 统一图片规格：480×480 正方形、居中、白底、WebP q75，与站内现有本地图一致
const IMAGE_SIZE = 480;
const normalizeImage = async (buf) => sharp(buf)
  .resize({
    width: IMAGE_SIZE,
    height: IMAGE_SIZE,
    fit: 'contain',
    position: 'center',
    background: { r: 255, g: 255, b: 255, alpha: 1 },
  })
  .webp({ quality: 75 })
  .toBuffer();

const findUrl = (obj) => {
  if (!obj) return null;
  if (typeof obj === 'string') return /^https?:\/\/\S+\.(png|jpe?g|webp|gif|avif)(\?\S*)?$/i.test(obj) ? obj : null;
  if (Array.isArray(obj)) {
    for (const v of obj) { const r = findUrl(v); if (r) return r; }
    return null;
  }
  if (typeof obj === 'object') {
    for (const v of Object.values(obj)) { const r = findUrl(v); if (r) return r; }
  }
  return null;
};

const uploadImage = async (buf, filename, token, albumId) => {
  const form = new FormData();
  form.append('file', new Blob([buf], { type: 'image/webp' }), filename);
  if (albumId) form.append('albumId', albumId);
  form.append('storage', 'member');
  const res = await fetch(UPLOAD_API, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(`响应不是 JSON: ${text.slice(0, 200)}`); }
  const url = findUrl(json);
  if (!url) throw new Error(`响应里找不到图片地址: ${JSON.stringify(json).slice(0, 300)}`);
  return url;
};

const main = async () => {
  const limit = parseInt(arg('limit', '0'), 10) || 0;
  const doUpload = hasFlag('upload');
  const saveImages = hasFlag('save-images') || doUpload;
  const token = process.env.HELIAR_TOKEN;
  const albumId = process.env.HELIAR_ALBUM_ID || arg('album', '');
  if (doUpload && !token) {
    console.error('缺少环境变量 HELIAR_TOKEN，无法上传。');
    process.exit(1);
  }
  const imagesDir = path.join(OUT_DIR, 'images');
  if (saveImages && !fs.existsSync(imagesDir)) fs.mkdirSync(imagesDir, { recursive: true });

  const products = await fetchProducts(limit);
  console.log(`抓到 ${products.length} 个商品`);

  const items = [];
  const uploadedCache = new Map(); // 源图地址 → 图床地址，避免同一张图重复上传
  const fetchImage = async (src, retries = 2) => {
    for (let i = 0; i <= retries; i++) {
      try {
        const res = await fetch(src);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return Buffer.from(await res.arrayBuffer());
      } catch (e) {
        if (i === retries) throw e;
        await new Promise((r) => setTimeout(r, 800 * (i + 1)));
      }
    }
    return null;
  };

  const uploadOne = async (src, baseName) => {
    if (uploadedCache.has(src)) return uploadedCache.get(src);
    let finalUrl = src;
    try {
      const raw = await fetchImage(src);
      const buf = await normalizeImage(raw);
      const file = `${baseName}.webp`;
      if (saveImages) fs.writeFileSync(path.join(imagesDir, file), buf);
      if (doUpload) {
        finalUrl = await uploadImage(buf, file, token, albumId);
        console.log(`  ↑ ${file}`);
      }
    } catch (e) {
      console.warn(`  处理失败 ${baseName}: ${e.message}，保留源链接`);
    }
    uploadedCache.set(src, finalUrl);
    return finalUrl;
  };

  for (const p of products) {
    const records = buildRecords(p);
    for (const record of records) {
      if (saveImages) {
        const next = [];
        for (let i = 0; i < record.images.length; i++) {
          const src = record.images[i].url;
          const baseName = `${p.handle}_${record.character || 'x'}_${i + 1}`;
          next.push({ url: await uploadOne(src, baseName) });
        }
        if (doUpload) {
          record.image = next[0]?.url || '';
          record.images = next;
        }
      }
      items.push(record);
    }
    console.log(`· ${p.title.slice(0, 42)} → ${records.length} 条`);
  }
  console.log(`共生成 ${items.length} 条记录`);

  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const out = path.join(OUT_DIR, `anique-aikatsu-${stamp}.json`);
  fs.writeFileSync(out, JSON.stringify({
    generatedAt: new Date().toISOString(),
    source: COLLECTION,
    upload: doUpload ? UPLOAD_API : null,
    productCount: products.length,
    count: items.length,
    items,
  }, null, 2), 'utf8');
  console.log(`\n✅ 草稿已生成: ${out}`);
  console.log('确认无误后再合并进 src/data/items.js（id 可留空，构建时会自动补）。');
};

main().catch((e) => { console.error('失败:', e.message); process.exit(1); });
