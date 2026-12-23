// Aliases are hints, not evidence that a service is reachable. Keep the same
// classifier in the UI, Worker and the isolated copy of the official script.
const places: Record<string, string> = {
  US: "美国|美國|美西|美东|美東|洛杉矶|洛杉磯|硅谷|西雅图|西雅圖|纽约|紐約|圣何塞|达拉斯|旧金山|USA|United States|Los Angeles|Seattle|New York|San Jose|San Francisco|Dallas|Chicago|Ashburn|LAX|SJC|SFO|DFW|JFK|IAD",
  CN: "中国大陆|中國大陸|大陆|大陸|内地|北京|上海|广州|深圳|China|Mainland",
  HK: "香港|Hong Kong|HongKong|HKG",
  MO: "澳门|澳門|Macau|Macao|MFM",
  TW: "台湾|台灣|台北|臺北|臺灣|高雄|Taiwan|Taipei|TPE",
  SG: "新加坡|狮城|獅城|Singapore|SIN|SGP",
  JP: "日本|东京|東京|大阪|札幌|福冈|Japan|Tokyo|Osaka|Fukuoka|NRT|HND|TYO|KIX",
  KR: "韩国|韓國|首尔|首爾|釜山|Korea|Seoul|Busan|ICN",
  GB: "英国|英國|伦敦|倫敦|UK|London|United Kingdom|Britain|LHR",
  DE: "德国|德國|法兰克福|法蘭克福|柏林|Germany|Frankfurt|Berlin|FRA",
  FR: "法国|法國|巴黎|France|Paris|CDG",
  CA: "加拿大|多伦多|多倫多|温哥华|溫哥華|Canada|Toronto|Vancouver|Montreal|YVR|YYZ",
  AU: "澳大利亚|澳大利亞|澳洲|悉尼|雪梨|墨尔本|Australia|Sydney|Melbourne|SYD",
  NL: "荷兰|荷蘭|阿姆斯特丹|Amsterdam|Netherlands|AMS",
  IN: "印度|孟买|孟買|新德里|India|Mumbai|Delhi|Chennai",
  RU: "俄罗斯|俄羅斯|莫斯科|Russia|Moscow",
  BR: "巴西|圣保罗|聖保羅|Brazil|Sao Paulo|São Paulo|GRU",
  TR: "土耳其|伊斯坦布尔|Turkey|Türkiye|Istanbul",
  TH: "泰国|泰國|曼谷|Thailand|Bangkok|BKK",
  VN: "越南|胡志明|河内|Vietnam|Hanoi|Ho Chi Minh|SGN",
  MY: "马来西亚|馬來西亞|大马|大馬|吉隆坡|Malaysia|Kuala Lumpur|KUL",
  AR: "阿根廷|布宜诺斯艾利斯|Argentina|Buenos Aires|EZE",
  ID: "印度尼西亚|印度尼西亞|印尼|雅加达|雅加達|Indonesia|Jakarta|CGK",
  PH: "菲律宾|菲律賓|马尼拉|馬尼拉|Philippines|Manila|MNL",
  NZ: "新西兰|紐西蘭|奥克兰|New Zealand|Auckland|AKL",
  AE: "阿联酋|阿聯酋|迪拜|杜拜|UAE|Dubai|DXB",
  ZA: "南非|约翰内斯堡|South Africa|Johannesburg|JNB",
  MX: "墨西哥|Mexico",
  ES: "西班牙|马德里|Spain|Madrid",
  IT: "意大利|義大利|米兰|米蘭|Italy|Milan",
  CH: "瑞士|苏黎世|Switzerland|Zurich|ZRH",
  SE: "瑞典|斯德哥尔摩|Sweden|Stockholm",
  PL: "波兰|波蘭|华沙|Poland|Warsaw",
  FI: "芬兰|芬蘭|赫尔辛基|Finland|Helsinki",
  IE: "爱尔兰|愛爾蘭|都柏林|Ireland|Dublin",
  IL: "以色列|特拉维夫|Israel|Tel Aviv",
  UA: "乌克兰|烏克蘭|基辅|Ukraine|Kyiv",
  CL: "智利|圣地亚哥|Chile|Santiago",
  KZ: "哈萨克斯坦|哈薩克斯坦|Kazakhstan",
};
const aliases = new Map<string, string>();
for (const [region, names] of Object.entries(places))
  for (const name of [region, ...names.split("|")])
    aliases.set(name.toUpperCase(), region);

// Match longer names first (印度尼西亚 contains 印度). English tokens can
// touch digits or CJK labels but must not match parts of words like "Russia".
const labels = [...aliases.keys()].sort((a, b) => b.length - a.length);
const latin = labels.filter((label) => /^[A-Z]/.test(label));
const tokens = new RegExp(
  "\\p{Regional_Indicator}{2}|" +
    labels.filter((label) => !/^[A-Z]/.test(label)).join("|") +
    "|(?<![a-z])(?:" +
    latin.join("|") +
    ")(?![a-z])",
  "giu",
);
const notice =
  /^(?:🌐\s*)?(?:https?:\/\/|(?:[\w-]+\.)+[a-z]{2,}(?:\/|$))|剩余流量|剩餘流量|套餐到期|重置剩余|重置剩餘|流量重置|到期时间|到期時間|官网地址|官網地址|traffic left|remaining (?:data|traffic)|expires? (?:on|at)/i;

// null means competing evidence or a notice, so even the entry IP must not decide.
function labelRegion(text: string): string | null | undefined {
  const clean = text
    .normalize("NFKC")
    .replace(/CN2(?:GIA|GT)?(?![a-z])/gi, " ")
    .replace(/\d(?:\.\d+)?\s*GB(?:ps|\/s)?(?![a-z])/gi, " ")
    .replace(/(?:https?:\/\/|www\.)\S+|(?:[\w-]+\.)+[a-z]{2,}\b/gi, " ");
  let region: string | undefined;
  for (const [token] of clean.matchAll(tokens)) {
    const key = token.toUpperCase();
    if (
      token !== key &&
      /^(IN|MY|IT|ID|US|IE)$/.test(key) &&
      /[a-z]\s+[a-z]/i.test(clean)
    )
      continue;
    const code =
      aliases.get(key) ??
      [...token]
        .map((c) => String.fromCharCode(c.codePointAt(0)! - 0x1f1e6 + 65))
        .join("");
    if (region && code !== region) return null;
    region = code;
  }
  return region;
}

export function inferRegion(name: string): string | undefined {
  return notice.test(name) ? undefined : (labelRegion(name) ?? undefined);
}

export function nodeLabelRegion(name: string, groups?: readonly string[]) {
  if (notice.test(name)) return null;
  let upstream: string | undefined;
  for (const group of groups ?? []) {
    if (notice.test(group)) continue;
    const candidate = labelRegion(group);
    if (candidate === null) return null;
    if (!candidate) continue;
    if (upstream && candidate !== upstream) return null;
    upstream = candidate;
  }
  if (upstream) return { region: upstream, region_source: "upstream" as const };
  const region = labelRegion(name);
  if (region === undefined || region === null) return region;
  return { region, region_source: "inferred" as const };
}
