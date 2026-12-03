import { describe, expect, it } from 'vitest';
import { DbSchemaExtractor } from '../db-schema-extractor.js';

describe('DbSchemaExtractor', () => {
  const extractor = new DbSchemaExtractor();

  it('extracts Drizzle SQLite/PG tables, primary keys, nullability, and references', async () => {
    const code = `
      import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';

      export const users = sqliteTable('users', {
        id: text('id').primaryKey(),
        email: text('email').notNull(),
      });

      export const orders = sqliteTable('orders', {
        id: text('id').primaryKey(),
        userId: text('user_id').notNull().references(() => users.id),
        totalCents: integer('total_cents'),
      });
    `;

    const entities = await extractor.extract('src/db/schema.ts', code);
    expect(entities).toHaveLength(2);
    expect(entities[0]).toMatchObject({
      tableName: 'users',
      schemaName: 'sqlite',
      columns: [
        { name: 'id', type: 'text', isPrimaryKey: true, nullable: false },
        { name: 'email', type: 'text', isPrimaryKey: false, nullable: false },
      ],
    });
    expect(entities[1]).toMatchObject({
      tableName: 'orders',
      relations: [{ field: 'userId', targetTable: 'users', kind: 'many-to-one' }],
    });
  });

  it('extracts Java JPA @Entity/@Table columns and relationships', async () => {
    const javaCode = `
      @Entity
      @Table(name = "purchase_orders", schema = "billing")
      public class PurchaseOrder {
        @Id
        private Long id;

        @Column(name = "order_code", nullable = false)
        private String orderCode;

        @ManyToOne
        private Customer customer;
      }
    `;

    const entities = await extractor.extract('src/main/java/com/acme/PurchaseOrder.java', javaCode);
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({
      tableName: 'purchase_orders',
      schemaName: 'billing',
      columns: [
        { name: 'id', type: 'Long', isPrimaryKey: true, nullable: false },
        { name: 'order_code', type: 'String', isPrimaryKey: false, nullable: false },
      ],
      relations: [{ field: 'customer', targetTable: 'Customer', kind: 'many-to-one' }],
    });
  });

  it('extracts Oracle/Postgres SQL CONSTRAINT PRIMARY KEY, ALTER TABLE FOREIGN KEY, comments, and compound types', async () => {
    const oracleDdl = `
      -- Batch header table
      CREATE TABLE CM_MIG_BATCH (
        BATCH_ID VARCHAR2(50) NOT NULL,
        TOTAL_AMOUNT NUMBER(19, 2),
        CONTRACT_ID VARCHAR2(50) NOT NULL,
        CONSTRAINT PK_CM_MIG_BATCH PRIMARY KEY (BATCH_ID)
      ) TABLESPACE USERS;

      /* Foreign key applied separately via ALTER TABLE */
      ALTER TABLE CM_MIG_BATCH
        ADD CONSTRAINT FK_BATCH_CONTRACT FOREIGN KEY (CONTRACT_ID) REFERENCES CM_CONTRACT(CONTRACT_ID);
    `;

    const entities = await extractor.extract(
      'src/main/resources/db.migration/02.ddl_cm_mig_batch.sql',
      oracleDdl,
    );
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({
      tableName: 'CM_MIG_BATCH',
      columns: [
        { name: 'BATCH_ID', type: 'VARCHAR2(50)', isPrimaryKey: true, nullable: false },
        { name: 'TOTAL_AMOUNT', type: 'NUMBER(19, 2)', isPrimaryKey: false, nullable: true },
        { name: 'CONTRACT_ID', type: 'VARCHAR2(50)', isPrimaryKey: false, nullable: false },
      ],
      relations: [{ field: 'CONTRACT_ID', targetTable: 'CM_CONTRACT', kind: 'many-to-one' }],
    });
  });

  it('handles Oracle SQL*Plus / delimiters, multi-schema tables, and Liquibase XML/YAML changelogs', async () => {
    const oracleSlashDdl = `
      CREATE TABLE auth.users (
        user_id VARCHAR2(36) PRIMARY KEY,
        email VARCHAR2(120) NOT NULL
      ) TABLESPACE USERS
      /

      CREATE TABLE billing.users (
        billing_id VARCHAR2(36) PRIMARY KEY,
        tax_code VARCHAR2(30)
      )
      /
    `;
    const sqlEntities = await extractor.extract('db/migration/01.ddl_users.sql', oracleSlashDdl);
    expect(sqlEntities).toHaveLength(2);
    expect(sqlEntities.map((e) => e.schemaName).sort()).toEqual(['auth', 'billing']);

    const liquibaseXml = `
      <databaseChangeLog>
        <changeSet id="1" author="dev">
          <createTable schemaName="core" tableName="audit_events">
            <column name="id" type="BIGINT"><constraints primaryKey="true" nullable="false"/></column>
            <column name="user_id" type="VARCHAR(64)"><constraints nullable="false"/></column>
          </createTable>
          <addForeignKeyConstraint baseTableSchemaName="core" baseTableName="audit_events" baseColumnNames="user_id" referencedTableName="users"/>
        </changeSet>
      </databaseChangeLog>
    `;
    const xmlEntities = await extractor.extract('db/changelog/001-audit.xml', liquibaseXml);
    expect(xmlEntities).toHaveLength(1);
    expect(xmlEntities[0]).toMatchObject({
      tableName: 'audit_events',
      schemaName: 'core',
      columns: [
        { name: 'id', type: 'BIGINT', isPrimaryKey: true, nullable: false },
        { name: 'user_id', type: 'VARCHAR(64)', isPrimaryKey: false, nullable: false },
      ],
      relations: [{ field: 'user_id', targetTable: 'users', kind: 'many-to-one' }],
    });

    const liquibaseYaml = `
databaseChangeLog:
  - changeSet:
      id: 2
      changes:
        - createTable:
            schemaName: wallet
            tableName: ledger_entries
            columns:
              - column:
                  name: entry_id
                  type: UUID
                  constraints:
                    primaryKey: true
                    nullable: false
              - column:
                  name: amount
                  type: DECIMAL(18,2)
    `;
    const yamlEntities = await extractor.extract('db/changelog/002-ledger.yaml', liquibaseYaml);
    expect(yamlEntities).toHaveLength(1);
    expect(yamlEntities[0]).toMatchObject({
      tableName: 'ledger_entries',
      schemaName: 'wallet',
      columns: [
        { name: 'entry_id', type: 'UUID', isPrimaryKey: true, nullable: false },
        { name: 'amount', type: 'DECIMAL(18,2)', isPrimaryKey: false, nullable: true },
      ],
    });
  });
});
