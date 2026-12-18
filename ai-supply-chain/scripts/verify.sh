#!/bin/bash
# 后端与 API 一键核验脚本
# 用法：bash scripts/verify.sh
set -e
cd "$(dirname "$0")/.."

BASE="${API_BASE:-http://localhost:3001}"
echo "===== 1. 后端健康检查 ====="
curl -s "$BASE/health" | python3 -m json.tool

echo ""
echo "===== 2. 登录（系统管理员 admin / Admin@123456） ====="
LOGIN=$(curl -s -X POST "$BASE/api/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"name":"admin","password":"Admin@123456"}')
echo "$LOGIN" | python3 -m json.tool
TOKEN=$(echo "$LOGIN" | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['token'])")

echo ""
echo "===== 2b. 注册新账号并登录 ====="
UNAME="verify_$(date +%s)"
curl -s -X POST "$BASE/api/auth/register" -H "Content-Type: application/json" \
  -d "{\"username\":\"$UNAME\",\"name\":\"核验用户\",\"password\":\"Pass@12345\"}" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print('注册:',d['data'],'| 角色:',d['data']['role'])"
curl -s -X POST "$BASE/api/auth/login" -H "Content-Type: application/json" \
  -d "{\"name\":\"$UNAME\",\"password\":\"Pass@12345\"}" \
  | python3 -c "import sys,json;d=json.load(sys.stdin);print('新用户登录: code=',d['code'])"

echo ""
echo "===== 3. 当前用户（需 JWT） ====="
curl -s "$BASE/api/auth/me" -H "Authorization: Bearer $TOKEN" | python3 -m json.tool

echo ""
echo "===== 4. 风险预警列表 ====="
curl -s "$BASE/api/issues" -H "Authorization: Bearer $TOKEN" | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print(f'预警数量: {len(d)}')
for i in d[:3]: print(f'  - {i[\"title\"]}  level={i[\"level\"]}')
"

echo ""
echo "===== 5. 首批全量数据概况（系统自动生成） ====="
curl -s "$BASE/api/foundation/summary" -H "Authorization: Bearer $TOKEN" | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print('来源:',d['source'],'| 生成时间:',d.get('generatedAt') or '—')
print('场地',d['counts']['locations'],'| 商品',d['counts']['skus'],'| 库存快照',d['counts']['snapshots'],'| 运单',d['counts']['shipments'])
"

echo ""
echo "===== 5b. 对接验收（预置仓储沙箱连接器） ====="
CONNECTOR_ID=$(curl -s "$BASE/api/connectors" -H "Authorization: Bearer $TOKEN" | python3 -c "
import sys,json
rows=json.load(sys.stdin)['data']
hit=next((r for r in rows if r.get('name','').find('仓储管理系统')>=0), rows[0] if rows else None)
print(hit['id'] if hit else '')
")
if [ -n "$CONNECTOR_ID" ]; then
  curl -s -X POST "$BASE/api/connectors/$CONNECTOR_ID/verify" -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" -d '{}' | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print('验收结果:', '通过' if d['passed'] else '未通过', '| 步骤:', len(d['steps']), '| 问题:', len(d['issues']))
"
else
  echo "暂无连接器，跳过验收"
fi

echo ""
echo "===== 6. AI 对话（Mock，带来源与规则版本） ====="
curl -s -X POST "$BASE/api/ai/chat" \
  -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"question":"今日缺货Top3是哪些？"}' | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print('回答:',d['text'][:120])
print('来源:',d['source'],'| 规则版本:',d['ruleVersion'])
"

echo ""
echo "===== 7. 审计记录 ====="
curl -s "$BASE/api/audit" -H "Authorization: Bearer $TOKEN" | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
print(f'审计记录数: {len(d)}')
for r in d[:3]: print(f'  - {r[\"action\"]} -> {r[\"target\"]}')
"

echo ""
echo "===== 8. 权限边界（未登录应 401） ====="
CODE=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/issues")
echo "未登录访问 /api/issues: HTTP $CODE (应为 401)"

echo ""
echo "===== 全部核验完成 ====="
