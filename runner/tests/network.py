"""A network of PyTorch, that container.sh trains with the limits of the container."""

import torch


def train(data, settings, track):
    from sklearn.preprocessing import StandardScaler

    scale = StandardScaler().fit(data.train[["a"]])
    learn = torch.tensor(scale.transform(data.train[["a"]]), dtype=torch.float32)
    answer = torch.tensor(data.train.outcome.to_numpy(), dtype=torch.float32)
    network = torch.nn.Sequential(torch.nn.Linear(1, 256), torch.nn.ReLU(), torch.nn.Linear(256, 1))
    learning = torch.optim.Adam(network.parameters(), lr=0.01)
    for epoch in range(5):
        for some in torch.randperm(len(learn)).split(256):
            learning.zero_grad()
            made = network(learn[some]).squeeze(1)
            torch.nn.functional.binary_cross_entropy_with_logits(made, answer[some]).backward()
            learning.step()
        track(epoch, scale, network)
    return track.best


def predict(model, records):
    return model.predict_proba(records[["a"]])[:, 1]
