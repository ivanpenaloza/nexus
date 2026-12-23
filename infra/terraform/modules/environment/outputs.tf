output "cluster_name" { value = aws_eks_cluster.this.name }
output "kubeconfig_command" {
  description = "Run this once to point kubectl at the cluster"
  value       = "aws eks update-kubeconfig --name ${aws_eks_cluster.this.name} --region ${data.aws_region.current.region} --alias ${aws_eks_cluster.this.name}"
}
output "url" { value = "https://${aws_cloudfront_distribution.this.domain_name}" }
