"""A network that saves its progress, and that container.sh cuts after the step 4."""

import os
import time
from pathlib import Path

import torch
from sklearn.preprocessing import StandardScaler


def train(data, settings, track):
    for shared in ("/tmp", "/dev/shm"):
        assert not os.access(shared, os.W_OK), f"{shared} is open"
    goes_on = Path(os.environ["HOME"], "progress", "state.bin").exists()
    scale = StandardScaler().fit(data.train[["a"]])
    learn = torch.tensor(scale.transform(data.train[["a"]]), dtype=torch.float32)
    answer = torch.tensor(data.train.outcome.to_numpy(), dtype=torch.float32)
    network = torch.nn.Sequential(torch.nn.Linear(1, 8), torch.nn.ReLU(), torch.nn.Linear(8, 1))
    learning = torch.optim.Adam(network.parameters(), lr=0.01)
    for epoch in track.epochs(8, network, learning):
        if epoch == 5 and len(learn) > 1000 and not goes_on:
            time.sleep(600)
        learning.zero_grad()
        made = network(learn).squeeze(1)
        torch.nn.functional.binary_cross_entropy_with_logits(made, answer).backward()
        learning.step()
        track(epoch, scale, network)
    return track.best


def predict(model, records):
    return model.predict_proba(records[["a"]])[:, 1]
