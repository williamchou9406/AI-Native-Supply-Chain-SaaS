/** 组织配置可分配角色：PRD 七类 + 遗留角色，与后端 rolePermSchema 保持一致。 */
export const ASSIGNABLE_ROLES = [
  '系统管理员', '总部供应链/采购', '城市经理', '店长',
  '门店收货员', '仓库人员', '物流人员', '供应链计划', '仓库主管',
]

/** 管理端账号授权可选角色（与组织配置同源，避免两处不一致）。 */
export const USER_ROLE_OPTIONS = ASSIGNABLE_ROLES
