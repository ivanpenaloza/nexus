# What the machine reads each time it starts, beside its passwords. None of it is secret.

locals {
  settings = {
    NEXUS_PORTAL_URL           = "https://${aws_cloudfront_distribution.this.domain_name}"
    NEXUS_EDITOR_SCREEN        = "https://${aws_cloudfront_distribution.editor.domain_name}"
    NEXUS_IMAGES               = aws_ecr_repository.this.repository_url
    NEXUS_DB_HOST              = aws_db_instance.this.address
    NEXUS_DB_NAME              = aws_db_instance.this.identifier
    NEXUS_DATA_DISK            = aws_ebs_volume.data.id
    NEXUS_LONG_MACHINE         = aws_instance.long.id
    NEXUS_OPEN_FROM            = var.open_from
    NEXUS_OPEN_UNTIL           = var.open_until
    NEXUS_TIMEZONE             = var.timezone
    NEXUS_LONGEST_WORK_HOURS   = tostring(var.longest_work_hours)
    NEXUS_ORGANIZATION         = var.organization
    NEXUS_EMAIL_DOMAINS        = var.email_domains
    NEXUS_ASSISTANT_ROLE       = var.assistant_role
    NEXUS_ASSISTANT_PARAMETERS = var.assistant_role == "" ? "" : var.assistant_parameters
    NEXUS_MAIL_ROLE            = var.mail_role
    NEXUS_MAIL_FROM            = var.mail_role == "" ? "" : var.mail_from
  }
}

# The file system behind each folder. The one of the trainings is in long.tf: both machines read it.
resource "aws_ssm_parameter" "folder" {
  for_each = toset(["bronze", "silver", "gold", "ml"])
  name     = "/${local.name}/settings/NEXUS_FOLDER_${upper(each.key)}"
  type     = "String"
  value    = aws_s3files_file_system.this[each.key].id
}

resource "aws_ssm_parameter" "setting" {
  # Parameter Store does not keep an empty text.
  for_each = toset([for name, value in local.settings : name if !contains(local.optional, name) || local.chosen[name]])
  name     = "/${local.name}/settings/${each.key}"
  type     = "String"
  value    = local.settings[each.key]
}

locals {
  optional = ["NEXUS_ASSISTANT_ROLE", "NEXUS_ASSISTANT_PARAMETERS", "NEXUS_MAIL_ROLE", "NEXUS_MAIL_FROM"]
  chosen = {
    NEXUS_ASSISTANT_ROLE       = var.assistant_role != ""
    NEXUS_ASSISTANT_PARAMETERS = var.assistant_role != ""
    NEXUS_MAIL_ROLE            = var.mail_role != ""
    NEXUS_MAIL_FROM            = var.mail_role != ""
  }
}
