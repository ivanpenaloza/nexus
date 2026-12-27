# How models will be made in Nexus: interactive designs

**Open [index.html](index.html) with a double click.** It is one file, it works without internet, and it can be sent to anyone.

These are designs, for showing the idea. Most of what they show is not built yet; on the map, each part says "Works today" or "New".

| Screen | What to show |
|---|---|
| The whole system | Press **Make a new model** or **A new day in production**, then **Play** or **Next**. Press any part to read about it |
| Data and features | Take out a source and see which features go with it. Press **Run** |
| Training | Create a folder and a file, choose trees or a neural network, press **Train**, compare, and make a version |
| Production | Put version 3 in production and go back. Ask for the score of one customer |

What is done in one screen stays there while the page is open. Reload the page to start again.

The customers are invented. The AUC, the KS and the changes of the features are real results of the sample project; the score in the example of the API is invented.

The design of the training was chosen on 2026-12-27 from five: everything inside the editor. The list of trainings, as in MLflow, will be the first page of each model.

## Changing it

The screens are in `source/screens/`: for each one, its HTML and its logic. Then make the file again:

```bash
cd portal && npm ci && cd ..                  # only the first time: React and the font come from here
node design/model-pipelines/source/build.mjs
```

It includes React (MIT licence) and the font Figtree (SIL Open Font License).
