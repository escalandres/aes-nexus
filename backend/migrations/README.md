# Migraciones SQL de AES Nexus (`backend/migrations`)

Scripts SQL idempotentes para PostgreSQL 16+ (compatibles con **Neon PostgreSQL** y **Docker PostgreSQL**) correspondientes a los módulos implementados en el backend:

1. `001_core_auth_and_tenancy.sql`: Extensión `pgcrypto`, función `fn_touch_updated_at()`, control `sys_schema_migrations`, organizaciones, usuarios (login corporativo), membresías, roles RBAC, API keys externas, secuencias de folios, idempotencia, auditoría e `int_external_id_mappings`.
2. `002_empresas_y_administracion.sql`: Tablas `admin_subsidiaries` (Empresas), `admin_departments` y `admin_locations` con llaves e índices por tenant y `external_id`.
3. `003_crm_y_empleados.sql`: Tablas `crm_clients`, `crm_suppliers` y `crm_employees` con restricciones CHECK, llaves foráneas e índices por RFC/email/código/`external_id`.
4. `004_productos_y_ventas.sql`: Tablas `sal_catalog_items`, `sal_quotes` y `sal_orders` con restricciones numéricas, llaves e índices de SKU/folio/`external_id`.
5. `005_compras_y_inventario.sql`: Tablas `ops_warehouses`, `ops_inventory`, `ops_stock_movements`, `pur_requisitions`, `pur_orders`, `pur_receptions` y `pur_supplier_returns` con índices de disponibilidad, kardex y `external_id`.
6. `006_seeds_y_vistas_operativas.sql`: Vistas `vw_inventory_availability` y `vw_external_id_directory`, triggers automáticos de `updated_at` y semillas idempotentes iniciales.
7. `007_crm_completo.sql`: Tablas `crm_supplier_bank_accounts`, `crm_payroll_runs`, `crm_opportunities` y `crm_activities`, índices parciales por `external_id`, triggers `updated_at`, vista `vw_crm_pipeline_summary` y semillas CRM iniciales.
8. `008_crm_integridad_y_indices.sql`: Integridad referencial multi-tenant (triggers y llaves únicas compuestas `(organization_id, id)` para clientes, proveedores, cuentas bancarias, oportunidades y actividades), restricciones de dominio, índices compuestos/parciales/GIN para consultas eficientes y vista `vw_crm_customer_360`.
9. `009_administracion_completo.sql`: Llave foránea `admin_departments.location_id`, tabla `admin_return_workflows` (flujos de devoluciones), triggers multi-tenant para departamentos y ubicaciones, índices optimizados de administración y auditoría, vista `vw_admin_structure_summary` y semillas estándar.
10. `010_ventas_completo.sql`: Tablas `sal_invoices` (Facturas) y `sal_customer_returns` (Devoluciones de Clientes), triggers de integridad referencial multi-tenant sobre cotizaciones, pedidos, facturas y devoluciones, índices por vigencia/vencimiento/CFDI/`external_id`, vista `vw_sales_summary` y semillas base de Ventas.
11. `011_compras_completo.sql`: Enriquecimiento de `pur_requisitions`, `pur_orders`, `pur_receptions` y `pur_supplier_returns`, creación de `pur_supplier_bills` (Facturas de Proveedor / CxP), triggers de integridad referencial multi-tenant, índices operativos, vista `vw_purchases_summary` y semillas base de Compras.
12. `012_operaciones_completo.sql`: Enriquecimiento de `ops_warehouses`, `ops_inventory`, `ops_stock_movements` (Kardex), `ops_transfers` (Traslados) y `ops_shipments` (Entregas), triggers de integridad referencial multi-tenant, índices operativos, vista `vw_operations_summary` y semillas base de Operaciones.

## Ejecución

- Desde el backend (usa `DB_PROVIDER=neon|docker|auto` de `.env`):
  ```bash
  npm run db:migrate
  ```
- Con `psql` directamente (ejemplo Docker o Neon):
  ```bash
  for f in backend/migrations/*.sql; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f"; done
  ```
