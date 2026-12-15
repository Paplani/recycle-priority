"""모든 표

번호: 0001
앞 번호: 
"""

import sqlalchemy as sa
from alembic import op

revision = '0001'
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'login_locks',
        sa.Column('login_key', sa.String(length=64), nullable=False),
        sa.Column('fail_count', sa.Integer(), nullable=False),
        sa.Column('locked_until', sa.DateTime(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('login_key', name=op.f('pk_login_locks')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_table(
        'menus',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('code', sa.String(length=20), nullable=False),
        sa.Column('name', sa.String(length=30), nullable=False),
        sa.Column('path', sa.String(length=100), nullable=True),
        sa.Column('area', sa.String(length=20), nullable=False),
        sa.Column('sort_order', sa.Integer(), nullable=False),
        sa.Column('is_active', sa.Boolean(), nullable=False),
        sa.Column('is_fixed', sa.Boolean(), nullable=False),
        sa.Column('in_nav', sa.Boolean(), nullable=False),
        sa.CheckConstraint("area IN ('USER', 'ADMIN')", name=op.f('ck_menus_area')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_menus')),
        sa.UniqueConstraint('code', name=op.f('uq_menus_code')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_table(
        'raw_files',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('file_name', sa.String(length=255), nullable=False),
        sa.Column('sha256', sa.String(length=64), nullable=False),
        sa.Column('row_count', sa.Integer(), nullable=False),
        sa.Column('first_loaded_at', sa.DateTime(), nullable=False),
        sa.Column('loaded_at', sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_raw_files')),
        sa.UniqueConstraint('file_name', name=op.f('uq_raw_files_file_name')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_table(
        'users',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('login_id', sa.String(length=20), nullable=False),
        sa.Column('display_name', sa.String(length=50), nullable=False),
        sa.Column('email', sa.String(length=254), nullable=True),
        sa.Column('phone', sa.String(length=11), nullable=True),
        sa.Column('password_hash', sa.String(length=255), nullable=True),
        sa.Column('role', sa.String(length=20), nullable=False),
        sa.Column('status', sa.String(length=20), nullable=False),
        sa.Column('join_route', sa.String(length=20), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.CheckConstraint("join_route IN ('SELF', 'ADMIN')", name=op.f('ck_users_join_route')),
        sa.CheckConstraint("role IN ('SUPER', 'MIDDLE', 'GENERAL', 'USER')", name=op.f('ck_users_role')),
        sa.CheckConstraint("status IN ('ACTIVE', 'INACTIVE', 'DELETED')", name=op.f('ck_users_status')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_users')),
        sa.UniqueConstraint('email', name=op.f('uq_users_email')),
        sa.UniqueConstraint('login_id', name=op.f('uq_users_login_id')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_table(
        'delegations',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('grantee_id', sa.BigInteger(), nullable=False),
        sa.Column('target_role', sa.String(length=20), nullable=False),
        sa.Column('menu_id', sa.BigInteger(), nullable=False),
        sa.Column('action', sa.String(length=20), nullable=False),
        sa.Column('is_active', sa.Boolean(), nullable=False),
        sa.Column('granted_by', sa.BigInteger(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('revoked_by', sa.BigInteger(), nullable=True),
        sa.Column('revoked_at', sa.DateTime(), nullable=True),
        sa.CheckConstraint("action IN ('ACCESS', 'READ', 'CREATE', 'UPDATE', 'DOWNLOAD', 'APPLY', 'STATUS')", name=op.f('ck_delegations_action')),
        sa.CheckConstraint("target_role IN ('SUPER', 'MIDDLE', 'GENERAL', 'USER')", name=op.f('ck_delegations_target_role')),
        sa.ForeignKeyConstraint(['granted_by'], ['users.id'], name=op.f('fk_delegations_granted_by')),
        sa.ForeignKeyConstraint(['grantee_id'], ['users.id'], name=op.f('fk_delegations_grantee_id')),
        sa.ForeignKeyConstraint(['menu_id'], ['menus.id'], name=op.f('fk_delegations_menu_id')),
        sa.ForeignKeyConstraint(['revoked_by'], ['users.id'], name=op.f('fk_delegations_revoked_by')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_delegations')),
        sa.UniqueConstraint('grantee_id', 'target_role', 'menu_id', 'action', name=op.f('uq_delegations_grantee_id_target_role_menu_id_action')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_delegations_granted_by'), 'delegations', ['granted_by'], unique=False)
    op.create_index(op.f('ix_delegations_menu_id'), 'delegations', ['menu_id'], unique=False)
    op.create_index(op.f('ix_delegations_revoked_by'), 'delegations', ['revoked_by'], unique=False)
    op.create_table(
        'inspection_requests',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('user_id', sa.BigInteger(), nullable=False),
        sa.Column('bin_id', sa.String(length=50), nullable=False),
        sa.Column('bin_name', sa.String(length=200), nullable=False),
        sa.Column('zone_id', sa.String(length=50), nullable=False),
        sa.Column('zone_name', sa.String(length=200), nullable=False),
        sa.Column('period_start', sa.DateTime(), nullable=False),
        sa.Column('reason', sa.String(length=500), nullable=False),
        sa.Column('req_state', sa.String(length=20), nullable=False),
        sa.Column('req_measured_at', sa.DateTime(), nullable=True),
        sa.Column('req_fill_pct', sa.Numeric(precision=11, scale=8), nullable=True),
        sa.Column('req_threshold_pct', sa.Numeric(precision=11, scale=8), nullable=False),
        sa.Column('status', sa.String(length=20), nullable=False),
        sa.Column('result', sa.String(length=20), nullable=True),
        sa.Column('handler_id', sa.BigInteger(), nullable=True),
        sa.Column('handled_at', sa.DateTime(), nullable=True),
        sa.Column('handle_reason', sa.String(length=500), nullable=True),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('open_key', sa.String(length=80), nullable=True),
        sa.CheckConstraint("result IN ('NEED_COLLECT', 'NEED_CHECK', 'ON_HOLD')", name=op.f('ck_inspection_requests_result')),
        sa.CheckConstraint("status IN ('RECEIVED', 'REVIEWING', 'DONE', 'HELD', 'CANCELLED')", name=op.f('ck_inspection_requests_status')),
        sa.ForeignKeyConstraint(['handler_id'], ['users.id'], name=op.f('fk_inspection_requests_handler_id')),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_inspection_requests_user_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_inspection_requests')),
        sa.UniqueConstraint('open_key', name=op.f('uq_inspection_requests_open_key')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_inspection_requests_bin_id'), 'inspection_requests', ['bin_id'], unique=False)
    op.create_index(op.f('ix_inspection_requests_handler_id'), 'inspection_requests', ['handler_id'], unique=False)
    op.create_index(op.f('ix_inspection_requests_status'), 'inspection_requests', ['status'], unique=False)
    op.create_index(op.f('ix_inspection_requests_user_id'), 'inspection_requests', ['user_id'], unique=False)
    op.create_table(
        'list_presets',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('user_id', sa.BigInteger(), nullable=False),
        sa.Column('name', sa.String(length=30), nullable=False),
        sa.Column('q', sa.String(length=200), nullable=True),
        sa.Column('zone_id', sa.String(length=50), nullable=True),
        sa.Column('bin_type', sa.String(length=50), nullable=True),
        sa.Column('state', sa.String(length=20), nullable=True),
        sa.Column('sort', sa.String(length=20), nullable=True),
        sa.Column('order', sa.String(length=20), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_list_presets_user_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_list_presets')),
        sa.UniqueConstraint('user_id', 'name', name=op.f('uq_list_presets_user_id_name')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_table(
        'member_logs',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('target_user_id', sa.BigInteger(), nullable=False),
        sa.Column('actor_user_id', sa.BigInteger(), nullable=True),
        sa.Column('action', sa.String(length=20), nullable=False),
        sa.Column('changed_fields', sa.String(length=255), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.CheckConstraint("action IN ('CREATE', 'UPDATE', 'ACTIVATE', 'DEACTIVATE', 'DELETE', 'PASSWORD_ISSUE', 'ROLE_CHANGE')", name=op.f('ck_member_logs_action')),
        sa.ForeignKeyConstraint(['actor_user_id'], ['users.id'], name=op.f('fk_member_logs_actor_user_id')),
        sa.ForeignKeyConstraint(['target_user_id'], ['users.id'], name=op.f('fk_member_logs_target_user_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_member_logs')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_member_logs_actor_user_id'), 'member_logs', ['actor_user_id'], unique=False)
    op.create_index(op.f('ix_member_logs_target_user_id'), 'member_logs', ['target_user_id'], unique=False)
    op.create_table(
        'permission_logs',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('kind', sa.String(length=20), nullable=False),
        sa.Column('target_role', sa.String(length=20), nullable=True),
        sa.Column('target_user_id', sa.BigInteger(), nullable=True),
        sa.Column('menu_id', sa.BigInteger(), nullable=True),
        sa.Column('action', sa.String(length=20), nullable=True),
        sa.Column('change_type', sa.String(length=20), nullable=False),
        sa.Column('before_value', sa.String(length=100), nullable=True),
        sa.Column('after_value', sa.String(length=100), nullable=True),
        sa.Column('actor_id', sa.BigInteger(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.CheckConstraint("kind IN ('PERMISSION', 'DELEGATION', 'MENU', 'ROLE')", name=op.f('ck_permission_logs_kind')),
        sa.ForeignKeyConstraint(['actor_id'], ['users.id'], name=op.f('fk_permission_logs_actor_id')),
        sa.ForeignKeyConstraint(['menu_id'], ['menus.id'], name=op.f('fk_permission_logs_menu_id')),
        sa.ForeignKeyConstraint(['target_user_id'], ['users.id'], name=op.f('fk_permission_logs_target_user_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_permission_logs')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_permission_logs_actor_id'), 'permission_logs', ['actor_id'], unique=False)
    op.create_index(op.f('ix_permission_logs_created_at'), 'permission_logs', ['created_at'], unique=False)
    op.create_index(op.f('ix_permission_logs_menu_id'), 'permission_logs', ['menu_id'], unique=False)
    op.create_index(op.f('ix_permission_logs_target_user_id'), 'permission_logs', ['target_user_id'], unique=False)
    op.create_table(
        'queue_items',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('bin_id', sa.String(length=50), nullable=False),
        sa.Column('bin_name', sa.String(length=200), nullable=False),
        sa.Column('zone_id', sa.String(length=50), nullable=False),
        sa.Column('zone_name', sa.String(length=200), nullable=False),
        sa.Column('period_start', sa.DateTime(), nullable=False),
        sa.Column('assignee', sa.String(length=50), nullable=False),
        sa.Column('due_date', sa.DateTime(), nullable=False),
        sa.Column('status', sa.String(length=20), nullable=False),
        sa.Column('created_by', sa.BigInteger(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('updated_by', sa.BigInteger(), nullable=True),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.Column('done_by', sa.BigInteger(), nullable=True),
        sa.Column('done_at', sa.DateTime(), nullable=True),
        sa.Column('deleted_by', sa.BigInteger(), nullable=True),
        sa.Column('deleted_at', sa.DateTime(), nullable=True),
        sa.Column('open_key', sa.String(length=50), nullable=True),
        sa.CheckConstraint("status IN ('WAITING', 'DONE')", name=op.f('ck_queue_items_status')),
        sa.ForeignKeyConstraint(['created_by'], ['users.id'], name=op.f('fk_queue_items_created_by')),
        sa.ForeignKeyConstraint(['deleted_by'], ['users.id'], name=op.f('fk_queue_items_deleted_by')),
        sa.ForeignKeyConstraint(['done_by'], ['users.id'], name=op.f('fk_queue_items_done_by')),
        sa.ForeignKeyConstraint(['updated_by'], ['users.id'], name=op.f('fk_queue_items_updated_by')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_queue_items')),
        sa.UniqueConstraint('open_key', name=op.f('uq_queue_items_open_key')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_queue_items_created_by'), 'queue_items', ['created_by'], unique=False)
    op.create_index(op.f('ix_queue_items_deleted_by'), 'queue_items', ['deleted_by'], unique=False)
    op.create_index(op.f('ix_queue_items_done_by'), 'queue_items', ['done_by'], unique=False)
    op.create_index(op.f('ix_queue_items_status'), 'queue_items', ['status'], unique=False)
    op.create_index(op.f('ix_queue_items_updated_by'), 'queue_items', ['updated_by'], unique=False)
    op.create_table(
        'raw_bins',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('file_id', sa.BigInteger(), nullable=False),
        sa.Column('row_no', sa.Integer(), nullable=False),
        sa.Column('bin_id', sa.String(length=50), nullable=False),
        sa.Column('bin_name', sa.String(length=200), nullable=False),
        sa.Column('zone_id', sa.String(length=50), nullable=False),
        sa.Column('zone_name', sa.String(length=200), nullable=False),
        sa.Column('bin_type', sa.String(length=50), nullable=False),
        sa.Column('threshold_pct', sa.Numeric(precision=11, scale=8), nullable=False),
        sa.Column('loaded_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['file_id'], ['raw_files.id'], name=op.f('fk_raw_bins_file_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_raw_bins')),
        sa.UniqueConstraint('bin_id', name=op.f('uq_raw_bins_bin_id')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_raw_bins_file_id'), 'raw_bins', ['file_id'], unique=False)
    op.create_table(
        'raw_load_errors',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('file_id', sa.BigInteger(), nullable=False),
        sa.Column('row_no', sa.Integer(), nullable=False),
        sa.Column('raw_text', sa.Text(), nullable=False),
        sa.Column('reason', sa.String(length=500), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['file_id'], ['raw_files.id'], name=op.f('fk_raw_load_errors_file_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_raw_load_errors')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_raw_load_errors_file_id'), 'raw_load_errors', ['file_id'], unique=False)
    op.create_table(
        'result_bundles',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('owner_id', sa.BigInteger(), nullable=False),
        sa.Column('period_start', sa.DateTime(), nullable=True),
        sa.Column('period_end', sa.DateTime(), nullable=True),
        sa.Column('status', sa.String(length=20), nullable=False),
        sa.Column('ordered_at', sa.DateTime(), nullable=True),
        sa.Column('order_file_id', sa.BigInteger(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('applied_at', sa.DateTime(), nullable=True),
        sa.CheckConstraint("status IN ('WAITING', 'READY', 'ERROR', 'CANCELLED', 'APPLIED', 'STALE')", name=op.f('ck_result_bundles_status')),
        sa.ForeignKeyConstraint(['owner_id'], ['users.id'], name=op.f('fk_result_bundles_owner_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_result_bundles')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_result_bundles_owner_id'), 'result_bundles', ['owner_id'], unique=False)
    op.create_table(
        'role_permissions',
        sa.Column('role', sa.String(length=20), nullable=False),
        sa.Column('menu_id', sa.BigInteger(), nullable=False),
        sa.Column('action', sa.String(length=20), nullable=False),
        sa.Column('granted', sa.Boolean(), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False),
        sa.CheckConstraint("action IN ('ACCESS', 'READ', 'CREATE', 'UPDATE', 'DOWNLOAD', 'APPLY', 'STATUS')", name=op.f('ck_role_permissions_action')),
        sa.CheckConstraint("role IN ('SUPER', 'MIDDLE', 'GENERAL', 'USER')", name=op.f('ck_role_permissions_role')),
        sa.ForeignKeyConstraint(['menu_id'], ['menus.id'], name=op.f('fk_role_permissions_menu_id')),
        sa.PrimaryKeyConstraint('role', 'menu_id', 'action', name=op.f('pk_role_permissions')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_table(
        'sessions',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('token_hash', sa.String(length=64), nullable=False),
        sa.Column('csrf_token', sa.String(length=64), nullable=False),
        sa.Column('user_id', sa.BigInteger(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('expires_at', sa.DateTime(), nullable=False),
        sa.Column('revoked_at', sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_sessions_user_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_sessions')),
        sa.UniqueConstraint('token_hash', name=op.f('uq_sessions_token_hash')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_sessions_user_id'), 'sessions', ['user_id'], unique=False)
    op.create_table(
        'inspection_logs',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('request_id', sa.BigInteger(), nullable=False),
        sa.Column('from_status', sa.String(length=20), nullable=True),
        sa.Column('to_status', sa.String(length=20), nullable=False),
        sa.Column('result', sa.String(length=20), nullable=True),
        sa.Column('reason', sa.String(length=500), nullable=True),
        sa.Column('actor_id', sa.BigInteger(), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.CheckConstraint("from_status IN ('RECEIVED', 'REVIEWING', 'DONE', 'HELD', 'CANCELLED')", name=op.f('ck_inspection_logs_from_status')),
        sa.CheckConstraint("result IN ('NEED_COLLECT', 'NEED_CHECK', 'ON_HOLD')", name=op.f('ck_inspection_logs_result')),
        sa.CheckConstraint("to_status IN ('RECEIVED', 'REVIEWING', 'DONE', 'HELD', 'CANCELLED')", name=op.f('ck_inspection_logs_to_status')),
        sa.ForeignKeyConstraint(['actor_id'], ['users.id'], name=op.f('fk_inspection_logs_actor_id')),
        sa.ForeignKeyConstraint(['request_id'], ['inspection_requests.id'], name=op.f('fk_inspection_logs_request_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_inspection_logs')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_inspection_logs_actor_id'), 'inspection_logs', ['actor_id'], unique=False)
    op.create_index(op.f('ix_inspection_logs_request_id'), 'inspection_logs', ['request_id'], unique=False)
    op.create_table(
        'raw_bin_collections',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('file_id', sa.BigInteger(), nullable=False),
        sa.Column('row_no', sa.Integer(), nullable=False),
        sa.Column('collection_id', sa.String(length=50), nullable=False),
        sa.Column('bin_id', sa.String(length=50), nullable=False),
        sa.Column('collected_at', sa.DateTime(), nullable=False),
        sa.Column('loaded_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['bin_id'], ['raw_bins.bin_id'], name=op.f('fk_raw_bin_collections_bin_id')),
        sa.ForeignKeyConstraint(['file_id'], ['raw_files.id'], name=op.f('fk_raw_bin_collections_file_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_raw_bin_collections')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_raw_bin_collections_bin_id_collected_at'), 'raw_bin_collections', ['bin_id', 'collected_at'], unique=False)
    op.create_index(op.f('ix_raw_bin_collections_collected_at'), 'raw_bin_collections', ['collected_at'], unique=False)
    op.create_index(op.f('ix_raw_bin_collections_collection_id'), 'raw_bin_collections', ['collection_id'], unique=False)
    op.create_index(op.f('ix_raw_bin_collections_file_id'), 'raw_bin_collections', ['file_id'], unique=False)
    op.create_table(
        'raw_bin_measurements',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('file_id', sa.BigInteger(), nullable=False),
        sa.Column('row_no', sa.Integer(), nullable=False),
        sa.Column('measurement_id', sa.String(length=50), nullable=False),
        sa.Column('bin_id', sa.String(length=50), nullable=False),
        sa.Column('measured_at', sa.DateTime(), nullable=False),
        sa.Column('fill_pct', sa.Numeric(precision=11, scale=8), nullable=False),
        sa.Column('loaded_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['bin_id'], ['raw_bins.bin_id'], name=op.f('fk_raw_bin_measurements_bin_id')),
        sa.ForeignKeyConstraint(['file_id'], ['raw_files.id'], name=op.f('fk_raw_bin_measurements_file_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_raw_bin_measurements')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_raw_bin_measurements_bin_id_measured_at'), 'raw_bin_measurements', ['bin_id', 'measured_at'], unique=False)
    op.create_index(op.f('ix_raw_bin_measurements_file_id'), 'raw_bin_measurements', ['file_id'], unique=False)
    op.create_index(op.f('ix_raw_bin_measurements_fill_pct'), 'raw_bin_measurements', ['fill_pct'], unique=False)
    op.create_index(op.f('ix_raw_bin_measurements_measured_at'), 'raw_bin_measurements', ['measured_at'], unique=False)
    op.create_index(op.f('ix_raw_bin_measurements_measurement_id'), 'raw_bin_measurements', ['measurement_id'], unique=False)
    op.create_table(
        'result_files',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('bundle_id', sa.BigInteger(), nullable=False),
        sa.Column('kind', sa.String(length=20), nullable=False),
        sa.Column('pin', sa.String(length=20), nullable=False),
        sa.Column('original_name', sa.String(length=255), nullable=False),
        sa.Column('uploaded_at', sa.DateTime(), nullable=False),
        sa.Column('exported_at', sa.DateTime(), nullable=True),
        sa.Column('uploader_id', sa.BigInteger(), nullable=False),
        sa.Column('row_count', sa.Integer(), nullable=True),
        sa.Column('status', sa.String(length=20), nullable=False),
        sa.Column('temp_path', sa.String(length=255), nullable=True),
        sa.Column('file_deleted_at', sa.DateTime(), nullable=True),
        sa.CheckConstraint("kind IN ('bin_latest', 'bin_hourly')", name=op.f('ck_result_files_kind')),
        sa.CheckConstraint("pin IN ('bin_latest', 'bin_hourly')", name=op.f('ck_result_files_pin')),
        sa.CheckConstraint("status IN ('CHECKED', 'ERROR', 'APPLIED', 'REPLACED', 'DISCARDED')", name=op.f('ck_result_files_status')),
        sa.ForeignKeyConstraint(['bundle_id'], ['result_bundles.id'], name=op.f('fk_result_files_bundle_id')),
        sa.ForeignKeyConstraint(['uploader_id'], ['users.id'], name=op.f('fk_result_files_uploader_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_result_files')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_result_files_bundle_id'), 'result_files', ['bundle_id'], unique=False)
    op.create_index(op.f('ix_result_files_uploader_id'), 'result_files', ['uploader_id'], unique=False)
    op.create_table(
        'active_periods',
        sa.Column('period_start', sa.DateTime(), nullable=False),
        sa.Column('period_end', sa.DateTime(), nullable=False),
        sa.Column('bundle_id', sa.BigInteger(), nullable=False),
        sa.Column('latest_file_id', sa.BigInteger(), nullable=False),
        sa.Column('hourly_file_id', sa.BigInteger(), nullable=False),
        sa.Column('ordered_at', sa.DateTime(), nullable=False),
        sa.Column('order_file_id', sa.BigInteger(), nullable=False),
        sa.Column('applied_at', sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(['bundle_id'], ['result_bundles.id'], name=op.f('fk_active_periods_bundle_id')),
        sa.ForeignKeyConstraint(['hourly_file_id'], ['result_files.id'], name=op.f('fk_active_periods_hourly_file_id')),
        sa.ForeignKeyConstraint(['latest_file_id'], ['result_files.id'], name=op.f('fk_active_periods_latest_file_id')),
        sa.ForeignKeyConstraint(['order_file_id'], ['result_files.id'], name=op.f('fk_active_periods_order_file_id')),
        sa.PrimaryKeyConstraint('period_start', name=op.f('pk_active_periods')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_active_periods_bundle_id'), 'active_periods', ['bundle_id'], unique=False)
    op.create_index(op.f('ix_active_periods_hourly_file_id'), 'active_periods', ['hourly_file_id'], unique=False)
    op.create_index(op.f('ix_active_periods_latest_file_id'), 'active_periods', ['latest_file_id'], unique=False)
    op.create_index(op.f('ix_active_periods_order_file_id'), 'active_periods', ['order_file_id'], unique=False)
    op.create_table(
        'bin_hourly_rows',
        sa.Column('period_start', sa.DateTime(), nullable=False),
        sa.Column('period_end', sa.DateTime(), nullable=False),
        sa.Column('zone_id', sa.String(length=50), nullable=False),
        sa.Column('zone_name', sa.String(length=200), nullable=False),
        sa.Column('bin_id', sa.String(length=50), nullable=False),
        sa.Column('bin_name', sa.String(length=200), nullable=False),
        sa.Column('hour_start', sa.DateTime(), nullable=False),
        sa.Column('measurement_count', sa.Integer(), nullable=False),
        sa.Column('over_count', sa.Integer(), nullable=False),
        sa.Column('avg_fill_pct', sa.Numeric(precision=11, scale=8), nullable=True),
        sa.Column('saved_file_id', sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(['saved_file_id'], ['result_files.id'], name=op.f('fk_bin_hourly_rows_saved_file_id')),
        sa.PrimaryKeyConstraint('period_start', 'period_end', 'bin_id', 'hour_start', name=op.f('pk_bin_hourly_rows')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_bin_hourly_rows_saved_file_id'), 'bin_hourly_rows', ['saved_file_id'], unique=False)
    op.create_table(
        'bin_latest_rows',
        sa.Column('period_start', sa.DateTime(), nullable=False),
        sa.Column('period_end', sa.DateTime(), nullable=False),
        sa.Column('zone_id', sa.String(length=50), nullable=False),
        sa.Column('zone_name', sa.String(length=200), nullable=False),
        sa.Column('bin_id', sa.String(length=50), nullable=False),
        sa.Column('bin_name', sa.String(length=200), nullable=False),
        sa.Column('bin_type', sa.String(length=50), nullable=False),
        sa.Column('measured_at', sa.DateTime(), nullable=True),
        sa.Column('last_collected_at', sa.DateTime(), nullable=True),
        sa.Column('fill_pct', sa.Numeric(precision=11, scale=8), nullable=True),
        sa.Column('threshold_pct', sa.Numeric(precision=11, scale=8), nullable=False),
        sa.Column('is_over_threshold', sa.Boolean(), nullable=True),
        sa.Column('saved_file_id', sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(['saved_file_id'], ['result_files.id'], name=op.f('fk_bin_latest_rows_saved_file_id')),
        sa.PrimaryKeyConstraint('period_start', 'period_end', 'bin_id', name=op.f('pk_bin_latest_rows')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_bin_latest_rows_saved_file_id'), 'bin_latest_rows', ['saved_file_id'], unique=False)
    op.create_table(
        'result_file_errors',
        sa.Column('id', sa.BigInteger(), autoincrement=True, nullable=False),
        sa.Column('file_id', sa.BigInteger(), nullable=False),
        sa.Column('error_no', sa.Integer(), nullable=False),
        sa.Column('row_no', sa.Integer(), nullable=True),
        sa.Column('column_name', sa.String(length=100), nullable=True),
        sa.Column('code', sa.String(length=30), nullable=False),
        sa.Column('reason', sa.String(length=500), nullable=False),
        sa.ForeignKeyConstraint(['file_id'], ['result_files.id'], name=op.f('fk_result_file_errors_file_id')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_result_file_errors')),
        mysql_charset='utf8mb4',
        mysql_collate='utf8mb4_bin',
        mysql_engine='InnoDB'
    )
    op.create_index(op.f('ix_result_file_errors_file_id'), 'result_file_errors', ['file_id'], unique=False)


def downgrade() -> None:
    # 색인은 표와 함께 지워진다.
    op.drop_table('result_file_errors')
    op.drop_table('bin_latest_rows')
    op.drop_table('bin_hourly_rows')
    op.drop_table('active_periods')
    op.drop_table('result_files')
    op.drop_table('raw_bin_measurements')
    op.drop_table('raw_bin_collections')
    op.drop_table('inspection_logs')
    op.drop_table('sessions')
    op.drop_table('role_permissions')
    op.drop_table('result_bundles')
    op.drop_table('raw_load_errors')
    op.drop_table('raw_bins')
    op.drop_table('queue_items')
    op.drop_table('permission_logs')
    op.drop_table('member_logs')
    op.drop_table('list_presets')
    op.drop_table('inspection_requests')
    op.drop_table('delegations')
    op.drop_table('users')
    op.drop_table('raw_files')
    op.drop_table('menus')
    op.drop_table('login_locks')
