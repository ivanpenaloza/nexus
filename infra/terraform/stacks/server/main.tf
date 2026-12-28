# The first server of Nexus in AWS: one machine, a PostgreSQL that AWS looks after, and a private
# entrance through CloudFront. It is on from Monday to Friday, 7:30 to 18:00, and longer while
# something is running. scripts/server.sh uses it; docs/architecture/infrastructure.md explains it.

terraform {
  required_version = ">= 1.11"
  required_providers {
    aws    = { source = "hashicorp/aws", version = ">= 6.0" }
    random = { source = "hashicorp/random", version = ">= 3.7" }
  }
  backend "s3" {
    key          = "server/terraform.tfstate"
    use_lockfile = true
    # bucket, region and profile come from ../../backend.hcl
  }
}

provider "aws" {
  profile             = var.aws_profile
  region              = var.region
  allowed_account_ids = [var.aws_account_id]
  default_tags { tags = { Project = "nexus-poc", Environment = "server", ManagedBy = "terraform" } }
}

locals {
  name = "nexus-server"
}

# --- The network -------------------------------------------------------------
# No NAT gateway: the machine goes out with an address of its own, that nobody can use to come in.

data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  zones = slice(data.aws_availability_zones.available.names, 0, 2)
}

resource "aws_vpc" "this" {
  cidr_block           = "10.61.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = local.name }
}

resource "aws_internet_gateway" "this" {
  vpc_id = aws_vpc.this.id
  tags   = { Name = local.name }
}

resource "aws_subnet" "machine" {
  vpc_id                  = aws_vpc.this.id
  availability_zone       = local.zones[0]
  cidr_block              = "10.61.0.0/24"
  map_public_ip_on_launch = true
  tags                    = { Name = "${local.name}-machine" }
}

# AWS asks for two zones, although the database is in one.
resource "aws_subnet" "database" {
  count             = 2
  vpc_id            = aws_vpc.this.id
  availability_zone = local.zones[count.index]
  cidr_block        = "10.61.${10 + count.index}.0/24"
  tags              = { Name = "${local.name}-database-${local.zones[count.index]}" }
}

resource "aws_route_table" "machine" {
  vpc_id = aws_vpc.this.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.this.id
  }
  tags = { Name = "${local.name}-machine" }
}

resource "aws_route_table_association" "machine" {
  subnet_id      = aws_subnet.machine.id
  route_table_id = aws_route_table.machine.id
}

resource "aws_security_group" "machine" {
  name_prefix = "${local.name}-machine-"
  description = "Only CloudFront comes in, by its private link"
  vpc_id      = aws_vpc.this.id
  lifecycle { create_before_destroy = true }
}

resource "aws_vpc_security_group_egress_rule" "machine" {
  security_group_id = aws_security_group.machine.id
  description       = "To AWS, and to download packages"
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_security_group" "database" {
  name_prefix = "${local.name}-database-"
  description = "Only the machine of Nexus comes in"
  vpc_id      = aws_vpc.this.id
  lifecycle { create_before_destroy = true }
}

resource "aws_vpc_security_group_ingress_rule" "database" {
  security_group_id            = aws_security_group.database.id
  referenced_security_group_id = aws_security_group.machine.id
  description                  = "PostgreSQL from the machine of Nexus"
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}
