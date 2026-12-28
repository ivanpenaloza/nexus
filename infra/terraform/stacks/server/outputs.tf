output "url" {
  description = "Where people open Nexus"
  value       = "https://${aws_cloudfront_distribution.this.domain_name}"
}

output "machine" {
  value = aws_instance.this.id
}

output "long_machine" {
  value = aws_instance.long.id
}

output "images" {
  value = aws_ecr_repository.this.repository_url
}

output "portal_bucket" {
  value = aws_s3_bucket.this["portal"].id
}

output "programs_bucket" {
  value = aws_s3_bucket.this["programs"].id
}

output "editor_url" {
  description = "The address of VS Code. People never write it: Nexus opens it inside its page"
  value       = "https://${aws_cloudfront_distribution.editor.domain_name}"
}
