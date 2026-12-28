"""What runs beside VS Code in its container.

VS Code, its extensions and Kiro need real files in a folder; Nexus keeps the files of a model in
its database. ``mirror`` makes both equal all the time, in the two directions. ``nexus`` is how it
reaches Nexus, with a key that only opens the files of one model. ``door`` is where Nexus asks for
a folder, and for what is not saved yet, and where the extension asks how it is going.

There are no records of customers here, and no password of Nexus: the person can run anything in
the terminal, and this container has internet.
"""
