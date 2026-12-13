BEGIN;

ALTER TABLE uml_nodes ADD COLUMN IF NOT EXISTS model_element_id uuid;

ALTER TABLE uml_attributes ADD COLUMN IF NOT EXISTS is_pk boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS project_baselines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  tag varchar(40) NOT NULL,
  name varchar(120) NOT NULL,
  description text,
  created_by uuid NOT NULL,
  diagram_count int NOT NULL DEFAULT 0,
  node_count int NOT NULL DEFAULT 0,
  connection_count int NOT NULL DEFAULT 0,
  snapshot_json text NOT NULL,
  repository_json text,
  approved_by uuid,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS project_model_elements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  canonical_key varchar(200) NOT NULL,
  name varchar(255) NOT NULL,
  node_type varchar(30) NOT NULL DEFAULT 'class',
  stereotype varchar(50),
  description text,
  attributes_json text NOT NULL DEFAULT '[]',
  methods_json text NOT NULL DEFAULT '[]',
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS project_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  diagram_id uuid,
  title varchar(180) NOT NULL,
  reviewer_name varchar(120) NOT NULL,
  review_date varchar(30) NOT NULL,
  outcome varchar(30) NOT NULL DEFAULT 'approved',
  findings text,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS project_rule_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
  auto_check_enabled boolean NOT NULL DEFAULT true,
  disabled_built_in_rules_json text NOT NULL DEFAULT '[]',
  custom_rules_json text NOT NULL DEFAULT '[]',
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS project_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  diagram_id uuid,
  title varchar(180) NOT NULL,
  description text,
  assignee_name varchar(120),
  status varchar(24) NOT NULL DEFAULT 'todo',
  estimated_hours float NOT NULL DEFAULT 4,
  planned_start varchar(30),
  planned_end varchar(30),
  actual_start varchar(30),
  actual_end varchar(30),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

ALTER TABLE project_baselines ADD COLUMN IF NOT EXISTS repository_json text;

ALTER TABLE project_baselines ADD COLUMN IF NOT EXISTS approved_by uuid;

CREATE INDEX IF NOT EXISTS case_model_key_idx ON project_model_elements(project_id, canonical_key);

ALTER TABLE project_rule_configs ADD COLUMN IF NOT EXISTS prototype_edits_json text NOT NULL DEFAULT '[]';

COMMIT;
