// =====================================================================
// Mihomo 配置覆盖脚本 (config/mihomo-override.js)
//
// 用于 Mihomo 运行期对从 external 订阅拉取的配置进行后处理：
//   - 强制 DIRECT 策略组仅由规则层控制（不进入代理策略组）
//   - 过滤无效/到期/公告节点
//   - 为 AI/影音/代理类域名注入对应策略组
//
// 适配 Mihomo 版本：v1.19.x（使用 `rule-providers` + `rules` + `proxy-groups`）
//
// 使用方式：在 Mihomo 配置的 `script` 或外部 JS 插件入口中加载本脚本，
// 并在 `parse(raw, { yaml })` 中对原始配置做覆盖并返回 yaml.stringify(config)。
// =====================================================================

"use strict";

module.exports = {
  // 适配的 Mihomo 最低版本（四元整数元组语义与客户端规则版本保持一致）
  min_mihomo_version: "1.19.0",

  // 策略组名称（与 external config/ParsersforClash.yml 保持一致）
  GROUP_DIRECT: "DIRECT",
  GROUP_PROXY: "扶梯出行",
  GROUP_AI: "人工智能",
  GROUP_MEDIA: "影音视听",

  parse(raw, { yaml }) {
    const config = yaml.parse(raw);

    // ── 1. 确保策略组结构（与 ParsersforClash.yml 同源，单一来源真理）
    if (!Array.isArray(config["proxy-groups"])) {
      config["proxy-groups"] = [];
    }

    // 仅当缺失时才补齐，避免覆盖用户已手动维护的策略组
    const ensureGroup = (name, type, proxies = []) => {
      const exists = config["proxy-groups"].some((g) => g.name === name);
      if (!exists) {
        config["proxy-groups"].push({ name, type, proxies });
      }
    };

    ensureGroup(this.GROUP_DIRECT, "select", []);
    ensureGroup(this.GROUP_PROXY, "select", ["自动优选", "人工选择"]);
    ensureGroup(this.GROUP_AI, "select", ["人工选择", "自动优选"]);
    ensureGroup(this.GROUP_MEDIA, "select", ["人工选择", "自动优选"]);

    // ── 2. DIRECT 只由规则层控制：不向 DIRECT 策略组注入任何代理节点
    //   即不在 proxy-groups 中把代理节点放入 DIRECT，直连流量完全由 rules 决定。
    const directGroup = config["proxy-groups"].find((g) => g.name === this.GROUP_DIRECT);
    if (directGroup) {
      directGroup.proxies = []; // 保持空：DIRECT 纯规则层控制
    }

    // ── 3. 过滤无效节点（订阅中的到期/流量/公告等信息节点）
    const trashRe = /(剩余|到期|官网|套餐|流量|重置|公告|客服|群组|频道)/i;
    const filterUsable = (names) => {
      const filtered = names.filter(
        (n) => typeof n === "string" && n.trim() && !trashRe.test(n)
      );
      return filtered.length ? filtered : names; // 全被过滤时回退全部，避免断连
    };

    const allNames = (config.proxies || [])
      .map((p) => (p && typeof p.name === "string" ? p.name : null))
      .filter(Boolean);
    const usableNames = filterUsable(allNames);

    // 将可用节点填入自动优选 / 人工选择
    for (const g of config["proxy-groups"]) {
      if (g.name === "自动优选" || g.name === "人工选择") {
        g.proxies = usableNames;
      }
    }

    // ── 4. 确保 rule-providers 指向 external 发布的规则集（版本化 URL，含 update-interval）
    const ruleProviders = {
      direct: {
        type: "http",
        behavior: "domain",
        format: "yaml",
        url: "https://raw.githubusercontent.com/akaspyrean/external/main/rules/direct.yaml",
        path: "./rules/direct.yaml",
        interval: 86400,
        proxy: this.GROUP_PROXY,
      },
      ad: {
        type: "http",
        behavior: "domain",
        format: "yaml",
        url: "https://raw.githubusercontent.com/akaspyrean/external/main/rules/ad.yaml",
        path: "./rules/ad.yaml",
        interval: 86400,
        proxy: this.GROUP_PROXY,
      },
      ai: {
        type: "http",
        behavior: "classical",
        format: "yaml",
        url: "https://raw.githubusercontent.com/akaspyrean/external/main/rules/ai.yaml",
        path: "./rules/ai.yaml",
        interval: 86400,
        proxy: this.GROUP_AI,
      },
      media: {
        type: "http",
        behavior: "classical",
        format: "yaml",
        url: "https://raw.githubusercontent.com/akaspyrean/external/main/rules/media.yaml",
        path: "./rules/media.yaml",
        interval: 86400,
        proxy: this.GROUP_MEDIA,
      },
      proxy: {
        type: "http",
        behavior: "domain",
        format: "yaml",
        url: "https://raw.githubusercontent.com/akaspyrean/external/main/rules/proxy.yaml",
        path: "./rules/proxy.yaml",
        interval: 86400,
        proxy: this.GROUP_PROXY,
      },
    };
    config["rule-providers"] = Object.assign({}, config["rule-providers"] || {}, ruleProviders);

    // ── 5. 分流规则：DIRECT 仅由规则层控制；广告 REJECT；其余按类别代理；兜底 扶梯出行
    const rules = [
      // 本地网络直连
      "GEOSITE,private,DIRECT",
      "IP-CIDR,127.0.0.0/8,DIRECT,no-resolve",
      "IP-CIDR,10.0.0.0/8,DIRECT,no-resolve",
      "IP-CIDR,172.16.0.0/12,DIRECT,no-resolve",
      "IP-CIDR,192.168.0.0/16,DIRECT,no-resolve",
      "IP-CIDR,100.64.0.0/10,DIRECT,no-resolve",
      // 规则集：DIRECT / REJECT / 分类代理
      "RULE-SET,direct,DIRECT",
      "RULE-SET,ad,REJECT",
      // OneDrive 特殊处理（与微软登录链路同线路直连）
      "PROCESS-NAME,OneDrive.exe,DIRECT",
      "PROCESS-NAME,OneDrive,DIRECT",
      "DOMAIN-SUFFIX,onedrive.live.com,扶梯出行",
      "DOMAIN-SUFFIX,onedrive.com,DIRECT",
      "DOMAIN-SUFFIX,sharepoint.com,DIRECT",
      // 分类
      "RULE-SET,ai,人工智能",
      "RULE-SET,media,影音视听",
      "RULE-SET,proxy,扶梯出行",
      // 国内直连
      "GEOSITE,cn,DIRECT",
      "GEOIP,CN,DIRECT,no-resolve",
      // 兜底：全部代理
      "MATCH,扶梯出行",
    ];
    config["rules"] = rules;

    return yaml.stringify(config);
  },
};
