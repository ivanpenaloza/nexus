# Passwords are made here once and kept only in Parameter Store: Terraform never writes them in its
# state. Then the database, with a copy that lets it go back to any minute of the last week.

locals {
  passwords = toset([
    "NEXUS_DB_PASSWORD",
    "NEXUS_MLFLOW_DB_PASSWORD",
    "NEXUS_MLFLOW_ADMIN_PASSWORD",
    "NEXUS_MLFLOW_SECRET_KEY",
    "NEXUS_SEED_PASSWORD",
    "NEXUS_AIRFLOW_DB_PASSWORD",
    "NEXUS_AIRFLOW_PASSWORD",
    "NEXUS_AIRFLOW_JWT_SECRET",
    "NEXUS_EDITOR_PASSWORD",
    # Turns the ids of customers into codes. If it changes, new tables no longer join with old ones.
    "NEXUS_ID_KEY",
  ])
}

ephemeral "random_password" "one" {
  for_each = local.passwords
  length   = 48
  special  = false
}

resource "aws_ssm_parameter" "password" {
  for_each = local.passwords
  name     = "/${local.name}/passwords/${each.key}"
  type     = "SecureString"
  value_wo = ephemeral.random_password.one[each.key].result
  # A new number writes a new password. Only the one of the database can ever change.
  value_wo_version = each.key == "NEXUS_DB_PASSWORD" ? var.database_password_version : 1
  lifecycle { prevent_destroy = true }
}

resource "aws_db_subnet_group" "this" {
  name       = local.name
  subnet_ids = aws_subnet.database[*].id
}

resource "aws_db_instance" "this" {
  identifier     = local.name
  engine         = "postgres"
  engine_version = "16"
  instance_class = var.database_size
  db_name        = "nexus"
  username       = "nexus"

  password_wo         = ephemeral.random_password.one["NEXUS_DB_PASSWORD"].result
  password_wo_version = var.database_password_version

  allocated_storage     = 20
  max_allocated_storage = 50
  storage_type          = "gp3"
  storage_encrypted     = true

  availability_zone      = local.zones[0]
  db_subnet_group_name   = aws_db_subnet_group.this.name
  vpc_security_group_ids = [aws_security_group.database.id]
  publicly_accessible    = false

  # In the hours when it is on (UTC): AWS makes no copy of a database that is stopped.
  backup_window              = "22:00-22:30"
  backup_retention_period    = 7
  maintenance_window         = "wed:20:00-wed:20:30"
  auto_minor_version_upgrade = true
  copy_tags_to_snapshot      = true

  deletion_protection       = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "${local.name}-last"
}
