# How models are made in Nexus: interactive designs

**Open [index.html](index.html) with a double click.** It is one file, it works without internet, and it can be sent to anyone.

These are the designs, for showing the idea to an audience. **The four screens are built in Nexus** since 2026-12-27 and work with real data: open a project and choose **The whole system**. What is still only here: telling the owners or training again when the AUC falls, and sources that are not files.

| Screen | What to show |
|---|---|
| The whole system | Press **Make a new model** or **A new day in production**, then **Play** or **Next**. Press any part to read about it |
| Data and features | Take out a source and see which features go with it. Press **Run** |
| Training | Create a folder and a file, choose trees or a neural network, press **Train**, compare, and make a version |
| Production | Put version 3 in production and go back. Ask for the score of one customer |

What is done in one screen stays there while the page is open. Reload the page to start again.

The customers are invented. The AUC, the KS and the changes of the features are real results of the sample project; the score in the example of the API is invented.

The design of the training was chosen on 2026-12-27 from five: everything inside the editor. The list of trainings, as in MLflow, is the first thing on the page of each model.

On 2026-12-28 the editor inside Nexus became VS Code, with Train, Compare and Version beside it in a panel that folds away (alternative B of three). The screen of Training here still shows the editor of before.

## Changing it

The screens are in `source/screens/`: for each one, its HTML and its logic. Then make the file again:

```bash
cd portal && npm ci && cd ..                  # only the first time: React and the font come from here
node design/model-pipelines/source/build.mjs
```

It includes React (MIT licence) and the font Figtree (SIL Open Font License).
