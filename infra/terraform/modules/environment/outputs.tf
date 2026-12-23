output "cluster_name" { value = aws_eks_cluster.this.name }
output "url" { value = "https://${aws_cloudfront_distribution.this.domain_name}" }
output "gate_user" { value = "nexus" }
output "gate_password" {
  value     = random_password.gate.result
  sensitive = true
}
