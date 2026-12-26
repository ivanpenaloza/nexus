# Brings Airflow's tables up to date and says how much may run at once. Then it ends.
set -eu
airflow db migrate
# A place is 512 MB. A block that needs more takes two or three places.
airflow pools set blocks 3 "Memory for the blocks of Nexus: 512 MB each place"
