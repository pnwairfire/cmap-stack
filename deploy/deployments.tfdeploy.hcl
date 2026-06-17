deployment "development" {
  inputs = {
    aws_region             = "us-west-2"
    aws_vpc_cidr           = "10.0.0.0/16"
    environment            = "dev"
    create_private_subnets = false
    create_vpc_endpoints   = false
    mssql_sa_password      = "your_strong_password_here"
    jwt_secret             = "your_jwt_secret_here"
  }
}

deployment "production" {
  inputs = {
    aws_region             = "us-west-2"
    aws_vpc_cidr           = "10.0.0.0/16"
    environment            = "prod"
    create_private_subnets = true
    create_vpc_endpoints   = true
    aws_db_username        = "dbadmin"
    aws_db_password        = "your_strong_password_here"
    jwt_secret             = "your_jwt_secret_here"
  }
}
