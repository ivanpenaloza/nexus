"""Pipelines: Nexus keeps them and their history, an engine runs them.

calendar   when a pipeline runs, in words and as times
engine     the port: what Nexus asks of an engine, in its own words
airflow    the adapter that does it with Airflow, the only one so far
publish    from a pipeline in Nexus to the plan an engine is given
sync       the loop that makes the engine match Nexus and brings back what happened
actions    what people do to pipelines and runs
collect    what a finished run leaves in Nexus: versions of models and evaluations
show       how all of it is told to the portal
"""
