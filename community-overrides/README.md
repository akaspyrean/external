# community-overrides/

社区纠错与补充分流规则。internal 构建管线在下一次发布前会读取本目录下
**已审核合并**的文件，并覆盖/补充内部补丁。

## 允许的文件格式

仅接受以下命名模式的文件（其他文件会被 CI 模板检查工作流拒绝）：

| 文件名 | 语法 | 行为类型 | 说明 |
| --- | --- | --- | --- |
| `override-direct.list` | Clash 规则文本 | classical | 强制补充到 direct（国内直连） |
| `override-proxy.list` | Clash 规则文本 | classical | 强制补充到 proxy（需代理） |
| `override-ai.list` | Clash 规则文本 | classical | 强制补充到 ai（AI 服务） |
| `override-media.list` | Clash 规则文本 | classical | 强制补充到 media（影音流媒体） |
| `override-ad.list` | Clash 规则文本 | classical | 强制补充到 ad（广告拦截） |
| `whitelist-ad.list` | Clash 规则文本 | classical | 从 ad 类别剔除（误杀申诉） |

## 允许的规则类型

仅接受下列 Mihomo 原生规则类型（每行一条，`#` 为注释，空行忽略）：

```
DOMAIN,example.com
DOMAIN-SUFFIX,example.com
DOMAIN-KEYWORD,example
IP-CIDR,192.168.0.0/16
IP-CIDR6,2001:db8::/32
```

- 不接受 `GEOSITE`、`GEOIP`、`PROCESS-NAME`、`URL-REGEX` 等需要
  GeoIP/GeoSite 数据或进程上下文的类型。
- 不接受 `no-resolve` 以外的附加参数。
- 域名统一小写；IP 网段使用 CIDR 表示法。

## 贡献流程

1. **Fork 本仓库**，新建分支 `community/<描述>`。
2. 在 `community-overrides/` 下添加或修改上述白名单文件之一。
3. 提交 PR，PR 描述必须包含：
   - **影响范围**：哪些域名/网段，属于哪一类；
   - **证据**：官方文档、抓包、RFC 或可复现的测试链接；
   - **测试方式**：说明如何验证（例如 `curl -x <proxy> https://...`）。
4. CI 模板检查工作流会自动运行：
   - JS 语法检查（`node --check`）
   - INI 解析检查（Python configparser 非 strict 模式）
   - YAML 解析检查（PyYAML strict）
   - 社区覆盖文件校验（格式、扩展名、规则类型、路径白名单）
5. 两位维护者审核后 squash merge。合并后由 internal 管线在**下一次发布**
   时生效，并通过 Release 发布。

## 测试方式

CI 会对合并的文件执行 `internal/src/validate_rules.py` 质量门禁，包括：

- 多格式语义一致性（`.list` 与 `.yaml` 解析后的语义必须相等）
- 与 Latest Release Manifest 相比条目数变化阈值（默认 ±20%）
- `tests/golden_domains.json` 黄金域名断言（含 ad 类关键域名不误杀）

## 冲突处理

- 同一域名同时出现在多个类别的覆盖文件中：**优先级**为
  `direct > ad > ai > media > proxy`（与 `config/policy.yaml` 的
  `priority_order` 一致）。
- `whitelist-ad.list` 中的域名会在 internal 构建时从 `ad` 类别剔除，
  即使 ad 上游清单包含该域名。
- 与 `internal/config/policy.yaml` 的 overrides 冲突时，**以 internal 的
  overrides 为准**（内部补丁优先于社区覆盖）。
- 无法自动解决冲突时，PR 会被标记 `conflict`，等待维护者人工裁决。

## 签名与完整性

社区覆盖合并后，由 internal 的 `release.yml` 工作流构建、验证并使用
Minisign 私钥签名发布。客户端（如 ClashEdge）只信任通过公钥验签的
Release 资产，不直接拉取 main 分支的社区文件。
