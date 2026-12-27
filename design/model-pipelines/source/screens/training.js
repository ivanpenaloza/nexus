// Logic of one screen: its state, and the values that its HTML reads as {{ name }}
class Component extends DCLogic {
  constructor(props) {
    super(props);
    const S = {"step": "train"};
    this.state = {
      step: S.step || 'code', from: 45, edited: false, phase: 'ready', round: 0, checks: 0, trained: {}, kind: 'trees',
      chosen: [44, 41], isOpen: !!S.open, isMaking: false, pick: 44, making: 0, version: 'none', approver: 'raul', note: '', sent: false,
      files: { ...{"README.md":"# Card default\n\nWho will miss their card payments in the next 90 days?\n\n- data: where the data comes from\n- features: how each feature is calculated\n- training: how the model learns\n- inference: how the model is used every day\n- tests: what must always be true\n","uv.lock":"# Made by uv. Nexus trains with exactly these libraries.\nversion = 1\nrequires-python = \">=3.12\"\n\n[[package]]\nname = \"scikit-learn\"\nversion = \"1.10.0\"\n\n[[package]]\nname = \"xgboost-cpu\"\nversion = \"3.5.0\"\n","data/sources.yaml":"# Data pipeline: what to bring, and from where\nsources:\n  card-accounts:\n    from: data lake\n    every: day\n  card-movements:\n    from: data lake\n    every: day\n  credit-bureau:\n    from: file\n    every: month\n  applications:\n    from: database\n    every: day\n  card-outcomes:\n    from: file\n    every: month\n","features/card_features.py":"\"\"\"Feature pipeline: from clean tables to the feature store.\"\"\"\n\n\ndef late_payments_6m(movements, day):\n    last = movements[movements.paid_on < day]  # never the future\n    recent = last[last.paid_on >= day - months(6)]\n    return recent[recent.is_late].groupby(\"account_id\").size()\n\n\ndef card_use(movements, accounts, day):\n    balance = movements[movements.day < day].groupby(\"account_id\").balance.last()\n    return balance / accounts.set_index(\"account_id\").credit_limit\n","training/columns.py":"\"\"\"The features that the model reads from the feature store.\"\"\"\nCOLUMNS = [\n    \"credit_limit\", \"card_use\", \"payment_ratio\",\n    \"late_payments_6m\", \"bureau_score\",\n    \"months_as_customer\", \"monthly_income\",\n    \"cash_advances_3m\", \"enquiries_6m\",\n]\n","training/trees.py":"\"\"\"Trees with XGBoost.\"\"\"\nimport xgboost as xgb\n\nfrom training.columns import COLUMNS\n\n\ndef train(data, settings, track):\n    learn = xgb.DMatrix(data.train[COLUMNS], data.train.outcome)\n    check = xgb.DMatrix(data.validation[COLUMNS], data.validation.outcome)\n    return xgb.train(\n        settings,\n        learn,\n        num_boost_round=400,\n        evals=[(learn, \"train\"), (check, \"validation\")],\n        early_stopping_rounds=20,\n        callbacks=[track],  # draws the curve in Nexus\n    )\n","training/network.py":"\"\"\"A neural network with two hidden layers.\"\"\"\nfrom sklearn.neural_network import MLPClassifier\nfrom sklearn.preprocessing import StandardScaler\n\nfrom training.columns import COLUMNS\n\n\ndef train(data, settings, track):\n    # The scale is learned only from the training data\n    scale = StandardScaler().fit(data.train[COLUMNS])\n    network = MLPClassifier(\n        hidden_layer_sizes=settings[\"layers\"],\n        learning_rate_init=settings[\"learning_rate\"],\n        alpha=settings[\"alpha\"],\n        batch_size=settings[\"batch_size\"],\n    )\n    learn = scale.transform(data.train[COLUMNS])\n    for epoch in range(120):\n        network.partial_fit(learn, data.train.outcome, classes=[0, 1])\n        if track(epoch, scale, network):  # stops when it no longer improves\n            break\n    return track.best\n","inference/predict.py":"\"\"\"The same features as in the training, for each new customer.\"\"\"\nfrom training.columns import COLUMNS\n\n\ndef predict(model, records):\n    return model.predict(records[COLUMNS])\n","tests/test_features.py":"def test_nothing_comes_from_the_future(features, movements, day):\n    later = movements[movements.paid_on >= day]\n    assert features(movements).equals(features(movements.drop(later.index)))\n"}, 'nexus.yaml': this.yaml(45) }, folders: ['data', 'features', 'inference', 'tests', 'training'], closed: { data: true, inference: true, tests: true },
      file: 'training/trees.py', at: 'training/trees.py', tabs: ['training/trees.py', 'features/card_features.py'], asking: '', draft: '', wrong: '', undo: null,
    };
  }
  runs() { return [{"n":46,"kind":"net","layers":"32 and 16","lr":0.001,"alpha":0.01,"auc":0.8043,"loss":0.2739,"tauc":0.8329,"best":61,"test":{"auc":0.8013,"ks":0.4622,"gini":0.6026,"top_decile_lift":3.8283},"va":[0.48,0.4867,0.5533,0.6502,0.7086,0.7363,0.7501,0.7577,0.7635,0.7673,0.7704,0.7726,0.7753,0.7772,0.7791,0.7807,0.7822,0.7837,0.7853,0.7865,0.788,0.7891,0.7902,0.7912,0.7922,0.793,0.7939,0.7945,0.7955,0.7963,0.797,0.7977,0.7984,0.7991,0.7994,0.7997,0.8002,0.8007,0.801,0.8015,0.8021,0.8024,0.8027,0.8028,0.8031,0.8033,0.8035,0.8035,0.8034,0.8034,0.8035,0.8036,0.8035,0.8035,0.8035,0.8035,0.8038,0.8039,0.8042,0.804,0.8042,0.8043,0.8042,0.8043,0.8046,0.8049,0.8049,0.8047,0.8049,0.8051,0.8053,0.8053,0.8054,0.8053,0.8052,0.8049,0.8048,0.8049,0.8047,0.8046,0.8046,0.8045],"tr":[0.4328,0.4625,0.5475,0.6541,0.7134,0.74,0.7539,0.7621,0.7681,0.7728,0.7767,0.7799,0.7829,0.7855,0.788,0.7902,0.7922,0.7942,0.7959,0.7976,0.7991,0.8007,0.8022,0.8035,0.8049,0.8063,0.8076,0.8089,0.81,0.8111,0.8122,0.8132,0.8143,0.8152,0.8161,0.8169,0.8177,0.8184,0.8191,0.8198,0.8205,0.8211,0.8218,0.8225,0.8232,0.8238,0.8245,0.8251,0.8257,0.8264,0.8269,0.8275,0.8281,0.8287,0.8292,0.8298,0.8303,0.8308,0.8313,0.8318,0.8324,0.8329,0.8335,0.834,0.8346,0.8352,0.8358,0.8364,0.8371,0.8378,0.8384,0.8391,0.8398,0.8403,0.8409,0.8415,0.842,0.8425,0.8431,0.8436,0.8441,0.8446]},{"n":45,"depth":3,"eta":0.064,"sub":0.83,"col":0.42,"w":24.0,"lam":6.8,"customers":6000,"months":"January 2026 to May 2026","auc":0.816,"loss":0.2672,"tauc":0.8401,"test":{"auc":0.8086,"ks":0.473,"gini":0.6172,"top_decile_lift":4.0319},"va":[0.7363,0.7558,0.7829,0.7915,0.7905,0.7781,0.7929,0.7958,0.7939,0.7889,0.7931,0.793,0.7928,0.7999,0.8027,0.8027,0.8019,0.8007,0.8024,0.8011,0.8063,0.8058,0.805,0.8056,0.8055,0.8053,0.8044,0.8058,0.8039,0.8054,0.8052,0.8038,0.8042,0.8058,0.8071,0.8067,0.8079,0.8078,0.8082,0.8073,0.808,0.8085,0.8087,0.8094,0.8093,0.8091,0.8081,0.8078,0.8088,0.8078,0.8072,0.8059,0.805,0.8062,0.8064,0.8072,0.807,0.8081,0.8088,0.8083,0.8089,0.8085,0.809,0.8094,0.8102,0.8105,0.8102,0.8104,0.8108,0.8116,0.811,0.8114,0.8125,0.8124,0.8125,0.8128,0.8128,0.8132,0.8131,0.813,0.8124,0.8128,0.8123,0.8131,0.813,0.8133,0.8132,0.8139,0.8138,0.8143,0.8142,0.8139,0.8136,0.8131,0.8137,0.8138,0.814,0.8146,0.8141,0.8139,0.814,0.8136,0.8132,0.8141,0.8139,0.8144,0.8146,0.814,0.8141,0.8141,0.814,0.8145,0.8147,0.815,0.8145,0.8143,0.8145,0.8145,0.8145,0.8143,0.8146,0.8149,0.8153,0.8153,0.8152,0.8154,0.8156,0.8154,0.8154,0.8151,0.8145,0.8143,0.8142,0.8146,0.8146,0.8141,0.8141,0.8144,0.8147,0.8144,0.8149,0.8149,0.815,0.8152,0.815,0.8154,0.8152,0.8153,0.815,0.8152,0.8156,0.8158,0.8158,0.8161,0.8163,0.8162,0.8162,0.816,0.8155,0.8158,0.8152,0.8153,0.8152,0.8151,0.8151,0.8155,0.8157,0.816,0.8152,0.8149,0.8153,0.8153,0.8153,0.8153,0.8151,0.8146,0.8146,0.8144],"tr":[0.729,0.7587,0.7736,0.7866,0.7959,0.7918,0.792,0.7953,0.7979,0.7953,0.7994,0.7979,0.7988,0.8034,0.8043,0.8046,0.804,0.8025,0.8022,0.8035,0.8052,0.805,0.806,0.8076,0.8077,0.8074,0.8068,0.8083,0.808,0.8088,0.8097,0.8105,0.8111,0.8126,0.8124,0.8126,0.8139,0.8146,0.8145,0.8152,0.8155,0.8154,0.816,0.8165,0.8163,0.8167,0.8172,0.8174,0.8182,0.8185,0.819,0.8191,0.8197,0.82,0.8203,0.8199,0.8199,0.8204,0.8207,0.8207,0.8208,0.8214,0.822,0.8226,0.8232,0.8237,0.8236,0.8235,0.824,0.8244,0.8249,0.8251,0.8254,0.8252,0.8256,0.8259,0.8261,0.8263,0.8267,0.827,0.8271,0.8274,0.8277,0.8286,0.8287,0.829,0.8291,0.8292,0.8292,0.8292,0.8294,0.8295,0.8296,0.8296,0.8302,0.8304,0.8306,0.8308,0.8312,0.8315,0.8323,0.8323,0.8324,0.8333,0.8333,0.8338,0.8339,0.834,0.8342,0.8344,0.8344,0.8343,0.8348,0.835,0.8352,0.8356,0.8356,0.8359,0.8361,0.8361,0.8363,0.8364,0.8366,0.8368,0.837,0.8371,0.8371,0.8372,0.8372,0.8373,0.8374,0.8373,0.8375,0.8375,0.8376,0.8377,0.8377,0.8377,0.838,0.838,0.8381,0.8381,0.8383,0.8385,0.8386,0.8386,0.8388,0.8389,0.839,0.8391,0.8391,0.8392,0.8393,0.8394,0.8395,0.8394,0.8398,0.8401,0.8402,0.8404,0.8405,0.8406,0.8408,0.8409,0.841,0.841,0.841,0.8413,0.8415,0.8416,0.8415,0.8418,0.8419,0.842,0.8422,0.8423,0.8424,0.8427]},{"n":44,"depth":8,"eta":0.047,"sub":0.79,"col":0.98,"w":14.0,"lam":4.2,"customers":6000,"months":"January 2026 to May 2026","auc":0.8184,"loss":0.2648,"tauc":0.8794,"test":{"auc":0.8075,"ks":0.4784,"gini":0.6151,"top_decile_lift":4.004},"va":[0.7489,0.764,0.777,0.7793,0.7872,0.788,0.7887,0.7912,0.7909,0.792,0.7939,0.796,0.7935,0.7926,0.792,0.7942,0.7942,0.7959,0.7972,0.7997,0.8026,0.8021,0.8035,0.8036,0.8046,0.804,0.8041,0.8049,0.8052,0.8053,0.8057,0.8039,0.8043,0.8034,0.8041,0.805,0.8046,0.8046,0.8056,0.8054,0.8058,0.8066,0.8064,0.8069,0.8073,0.8075,0.8081,0.808,0.8084,0.8082,0.8087,0.8094,0.81,0.8105,0.8116,0.8122,0.8128,0.8126,0.8126,0.8127,0.813,0.8131,0.8141,0.8143,0.8145,0.8135,0.8141,0.8141,0.8142,0.8142,0.8145,0.8143,0.814,0.8141,0.8142,0.8144,0.8143,0.8149,0.8155,0.8155,0.8152,0.8155,0.815,0.8154,0.8162,0.8165,0.8168,0.8168,0.8164,0.8174,0.8171,0.8175,0.8174,0.8173,0.8173,0.8177,0.8182,0.8185,0.8179,0.8182,0.818,0.8177,0.8181,0.8186,0.8183,0.8181,0.8177,0.8176,0.8179,0.8176,0.818,0.8184,0.8185,0.8184,0.8186,0.8184,0.8184,0.8177,0.8176,0.8177,0.8172,0.817,0.8172,0.8167,0.8166,0.8168,0.8167,0.817,0.8167,0.8164,0.816,0.8159],"tr":[0.7659,0.7879,0.7952,0.7981,0.802,0.8064,0.8087,0.8086,0.8088,0.8096,0.8143,0.8152,0.8183,0.8188,0.8214,0.8215,0.8228,0.8227,0.824,0.8246,0.8251,0.8265,0.8276,0.8283,0.8289,0.8296,0.831,0.8311,0.8321,0.8332,0.8338,0.8343,0.8352,0.8368,0.8371,0.8373,0.8382,0.8396,0.8402,0.8416,0.8422,0.8428,0.8432,0.8439,0.8439,0.8446,0.8452,0.8455,0.8472,0.8476,0.8485,0.8492,0.8497,0.8501,0.8512,0.8519,0.8523,0.8533,0.8539,0.8545,0.8549,0.8552,0.8559,0.8565,0.8571,0.8575,0.8577,0.8588,0.8592,0.8598,0.8603,0.861,0.8617,0.8622,0.8625,0.8628,0.8633,0.8636,0.8643,0.8647,0.8654,0.8657,0.8659,0.8664,0.8668,0.8674,0.8679,0.8686,0.8691,0.8695,0.87,0.8705,0.8707,0.8711,0.8712,0.8718,0.8725,0.8727,0.8734,0.8741,0.8745,0.8749,0.8754,0.8758,0.8761,0.8767,0.8773,0.8778,0.8783,0.8788,0.8791,0.8794,0.8798,0.8801,0.8804,0.8808,0.881,0.8816,0.8823,0.8831,0.8836,0.884,0.8845,0.8848,0.8852,0.8858,0.8862,0.8866,0.887,0.8874,0.888,0.8881]},{"n":41,"depth":6,"eta":0.077,"sub":0.82,"col":0.75,"w":10.0,"lam":1.7,"customers":6000,"months":"January 2026 to May 2026","auc":0.8054,"loss":0.2706,"tauc":0.8845,"test":{"auc":0.8037,"ks":0.47,"gini":0.6075,"top_decile_lift":3.9441},"va":[0.7286,0.7564,0.7736,0.7688,0.7723,0.7736,0.7785,0.7788,0.7787,0.7856,0.7897,0.7912,0.7891,0.7903,0.792,0.7951,0.7932,0.7968,0.7991,0.8021,0.8024,0.8023,0.8027,0.8027,0.8014,0.8018,0.802,0.8018,0.802,0.8023,0.801,0.8014,0.8007,0.8004,0.8011,0.8009,0.8007,0.8011,0.802,0.8024,0.8023,0.8034,0.8033,0.804,0.8036,0.8041,0.805,0.8049,0.8054,0.8047,0.8049,0.8038,0.8045,0.8042,0.8043,0.8041,0.8054,0.8045,0.8037,0.8032,0.8029,0.803,0.8034,0.8031,0.8036,0.8032,0.8029,0.8031,0.8027,0.8031,0.8024,0.8015,0.8023,0.8023,0.8025,0.8027,0.8024],"tr":[0.7795,0.8077,0.818,0.8202,0.8263,0.8274,0.8287,0.8284,0.8327,0.8367,0.8396,0.8401,0.8417,0.8426,0.8457,0.8473,0.8487,0.8493,0.851,0.8525,0.8546,0.8553,0.8573,0.8595,0.8603,0.862,0.8632,0.8637,0.8644,0.8656,0.8667,0.8673,0.8679,0.8689,0.8698,0.87,0.871,0.8722,0.8728,0.874,0.8742,0.8752,0.8756,0.8761,0.8767,0.8776,0.8783,0.8789,0.8797,0.8805,0.8809,0.8816,0.8825,0.883,0.8833,0.8837,0.8845,0.8854,0.8863,0.8867,0.8871,0.8874,0.8882,0.8887,0.8888,0.8894,0.8898,0.89,0.8905,0.891,0.8918,0.8925,0.8932,0.8937,0.8948,0.8953,0.896]},{"n":38,"depth":5,"eta":0.02,"sub":0.63,"col":0.64,"w":17.0,"lam":1.3,"customers":6000,"months":"January 2026 to May 2026","auc":0.8162,"loss":0.2672,"tauc":0.8532,"test":{"auc":0.8093,"ks":0.4764,"gini":0.6185,"top_decile_lift":4.0279},"va":[0.735,0.7794,0.7899,0.7906,0.7843,0.7841,0.7873,0.7861,0.7921,0.7927,0.7961,0.7996,0.7971,0.796,0.7968,0.7983,0.7981,0.7977,0.7982,0.8003,0.8008,0.8016,0.803,0.8031,0.8026,0.8041,0.8038,0.8049,0.8049,0.8047,0.8058,0.8064,0.8069,0.8065,0.8073,0.808,0.8072,0.806,0.8057,0.8054,0.8045,0.805,0.8055,0.8066,0.8072,0.8061,0.8049,0.8045,0.8049,0.8036,0.8034,0.8033,0.8033,0.803,0.8035,0.8048,0.805,0.8055,0.8053,0.805,0.8059,0.8053,0.8058,0.8062,0.807,0.8079,0.8085,0.8084,0.8085,0.8089,0.8086,0.8084,0.8084,0.8083,0.8084,0.8089,0.8091,0.8094,0.8098,0.8102,0.8098,0.8099,0.8099,0.8102,0.8109,0.8111,0.811,0.8114,0.8117,0.8113,0.8113,0.8113,0.8112,0.8108,0.811,0.8111,0.8115,0.8122,0.8123,0.8123,0.8121,0.8122,0.8121,0.8126,0.8124,0.8125,0.8123,0.8125,0.8126,0.8121,0.8125,0.8121,0.812,0.8121,0.8119,0.8114,0.8117,0.8118,0.812,0.8119,0.8121,0.8125,0.8129,0.813,0.8134,0.8129,0.8133,0.8134,0.8134,0.8129,0.8131,0.8132,0.8131,0.8133,0.8133,0.8131,0.8134,0.8134,0.8135,0.8132,0.8133,0.813,0.8131,0.813,0.8132,0.8136,0.8138,0.8134,0.8134,0.8132,0.8135,0.8133,0.8133,0.8132,0.8134,0.8133,0.8132,0.8134,0.8135,0.8134,0.813,0.813,0.8129,0.8132,0.8131,0.8133,0.8136,0.8134,0.8135,0.8135,0.8137,0.814,0.8142,0.8146,0.8147,0.8145,0.8144,0.8144,0.8142,0.8144,0.8143,0.8144,0.8145,0.8145,0.8145,0.8143,0.8145,0.8144,0.8146,0.8146,0.8146,0.8147,0.8145,0.8148,0.8148,0.8147,0.815,0.8149,0.8149,0.8148,0.8147,0.8147,0.8146,0.8148,0.8148,0.8149,0.8145,0.8145,0.8144,0.8143,0.8145,0.8146,0.815,0.8149,0.8151,0.8151,0.8152,0.8152,0.8152,0.8151,0.815,0.8155,0.8149,0.8152,0.8153,0.8149,0.8148,0.8149,0.8152,0.8151,0.8148,0.8147,0.8149,0.8151,0.8151,0.8151,0.8153,0.8154,0.8156,0.8158,0.8154,0.8157,0.8157,0.8159,0.8159,0.8159,0.8162,0.8159,0.8156,0.8158,0.8157,0.8157,0.8154,0.8153,0.8152,0.8152,0.8152,0.8153,0.8155,0.8153,0.8154,0.8151,0.815,0.8148,0.815,0.815,0.8152],"tr":[0.7555,0.7855,0.7851,0.7903,0.7935,0.7956,0.7958,0.7963,0.8031,0.8049,0.8067,0.8072,0.8098,0.8098,0.812,0.8132,0.8132,0.8129,0.8134,0.8142,0.8142,0.8146,0.8157,0.8174,0.8176,0.8173,0.8166,0.8176,0.8175,0.8182,0.8181,0.8194,0.819,0.8193,0.8199,0.8197,0.82,0.8205,0.8202,0.8212,0.8212,0.8214,0.8211,0.8212,0.8214,0.8214,0.8217,0.8217,0.8227,0.8229,0.8241,0.8245,0.8241,0.8244,0.8248,0.8251,0.8253,0.825,0.8255,0.8257,0.8255,0.8259,0.8266,0.8269,0.8269,0.8273,0.8271,0.8272,0.8275,0.8276,0.8281,0.8281,0.8282,0.8286,0.8288,0.8288,0.8288,0.8286,0.8293,0.8299,0.83,0.8301,0.8304,0.8306,0.8313,0.8314,0.8316,0.8317,0.8317,0.8318,0.832,0.8321,0.832,0.8324,0.8331,0.8332,0.8332,0.8334,0.8334,0.8337,0.8339,0.8339,0.8341,0.8343,0.8345,0.8347,0.8349,0.8348,0.8351,0.8352,0.8354,0.8353,0.8353,0.8355,0.8357,0.8358,0.836,0.8363,0.8366,0.8367,0.8368,0.837,0.8372,0.8374,0.8374,0.8375,0.8375,0.8376,0.8379,0.8381,0.8382,0.8384,0.8385,0.8385,0.8386,0.8388,0.8389,0.839,0.8391,0.8394,0.8395,0.8395,0.8397,0.8401,0.8402,0.8404,0.8406,0.8406,0.8408,0.8411,0.8415,0.8417,0.8419,0.842,0.8421,0.8423,0.8423,0.8426,0.8428,0.8428,0.8431,0.8432,0.8433,0.8433,0.8433,0.8435,0.8437,0.8439,0.8438,0.8439,0.844,0.8441,0.8443,0.8445,0.8447,0.8449,0.845,0.845,0.8451,0.8454,0.8454,0.8455,0.8457,0.8458,0.846,0.8461,0.8462,0.8463,0.8465,0.8465,0.8467,0.8467,0.8467,0.8468,0.847,0.8472,0.8472,0.8473,0.8475,0.8477,0.8478,0.8479,0.8481,0.8482,0.8482,0.8483,0.8483,0.8486,0.8486,0.8487,0.8488,0.8488,0.8489,0.849,0.8491,0.849,0.8494,0.8494,0.8497,0.8498,0.85,0.8502,0.8504,0.8505,0.8507,0.8508,0.8509,0.851,0.8512,0.8513,0.8515,0.8516,0.8517,0.8517,0.8519,0.852,0.852,0.8521,0.8522,0.8523,0.8525,0.8526,0.8527,0.8528,0.8529,0.853,0.8532,0.8533,0.8535,0.8535,0.8536,0.8537,0.854,0.854,0.854,0.8541,0.8542,0.8544,0.8545,0.8545,0.8546,0.8547,0.8548,0.8549,0.855,0.855,0.8552]}]; }
  yaml(n) {
    const r = this.runs().find((x) => x.n === n), end = '\n# A version is made only within these limits\nlimits:\n  auc: 0.75\n  ks: 0.35\n';
    const head = 'model: card-default\n\ndata:\n  table: card-features\n  version: v0003\n  outcome: defaulted\n\n';
    if (r.kind === 'net') return head + 'train: training/network.py\nsettings:\n  layers: [' + r.layers.replace(' and ', ', ') + ']\n  learning_rate: ' + r.lr + '\n  alpha: ' + r.alpha + '\n  batch_size: 128\n' + end;
    return head + 'train: training/trees.py\nsettings:\n  max_depth: ' + r.depth + '\n  eta: ' + r.eta + '\n  subsample: ' + r.sub + '\n  colsample_bytree: ' + r.col + '\n  min_child_weight: ' + r.w + '\n  reg_lambda: ' + r.lam + '\n' + end;
  }
  parent(path) { return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''; }
  open(path) { const s = this.state; this.setState({ file: path, at: path, tabs: s.tabs.includes(path) ? s.tabs : [...s.tabs, path], asking: '', wrong: '' }); }
  save(event) {
    if (event && event.preventDefault) event.preventDefault();
    const s = this.state, isFolder = s.folders.includes(s.at), here = s.asking === 'rename' ? this.parent(s.at) : isFolder ? s.at : this.parent(s.at);
    const name = s.draft.trim().replace(/^\/+|\/+$/g, ''), path = (here ? here + '/' : '') + name;
    if (!name) return this.setState({ wrong: 'Write a name.' });
    if (!/^[\w.-]+(\/[\w.-]+)*$/.test(name) || name.split('/').some((x) => /^\.+$/.test(x))) return this.setState({ wrong: 'Use letters, numbers, . - and _' });
    if (!(s.asking === 'rename' && path === s.at) && (path in s.files || s.folders.includes(path))) return this.setState({ wrong: 'That name is already used here.' });
    const above = [];
    for (let p = this.parent(path); p; p = this.parent(p)) { if (p in s.files) return this.setState({ wrong: p + ' is a file.' }); above.push(p); }
    const add = (list) => [...new Set([...s.folders, ...list])], closed = { ...s.closed };
    above.forEach((p) => delete closed[p]);
    const done = { asking: '', draft: '', wrong: '', undo: null, closed };
    if (s.asking === 'folder') return this.setState({ ...done, folders: add([...above, path]), at: path });
    if (s.asking === 'file') return this.setState({ ...done, folders: add(above), files: { ...s.files, [path]: '' }, tabs: [...s.tabs, path], file: path, at: path });
    if (s.at === path) return this.setState(done);
    if (path.startsWith(s.at + '/')) return this.setState({ wrong: 'A folder cannot go inside itself.' });
    const move = (p) => (p === s.at ? path : p.startsWith(s.at + '/') ? path + p.slice(s.at.length) : p);
    this.setState({ ...done, files: Object.fromEntries(Object.entries(s.files).map(([k, v]) => [move(k), v])), folders: [...new Set([...s.folders.map(move), ...above])], tabs: s.tabs.map(move), file: move(s.file), at: path });
  }
  remove() {
    const s = this.state, gone = (p) => p === s.at || p.startsWith(s.at + '/');
    const files = Object.fromEntries(Object.entries(s.files).filter(([k]) => !gone(k))), tabs = s.tabs.filter((p) => !gone(p));
    if (!Object.keys(files).length) return this.setState({ wrong: 'A project needs one file or more.' });
    const file = gone(s.file) ? tabs[0] || Object.keys(files)[0] : s.file;
    this.setState({ files, folders: s.folders.filter((p) => !gone(p)), tabs: tabs.length ? tabs : [file], file, at: file, asking: '', wrong: '', undo: { what: s.at, files: s.files, folders: s.folders, tabs: s.tabs, file: s.file, at: s.at } });
  }
  tree() {
    const s = this.state, rows = [];
    const walk = (dir, depth) => {
      const inside = (p) => this.parent(p) === dir;
      s.folders.filter(inside).sort().forEach((p) => { const isShut = !!s.closed[p]; rows.push({ p, depth, isFolder: true, isShut }); if (!isShut) walk(p, depth + 1); });
      Object.keys(s.files).filter(inside).sort().forEach((p) => rows.push({ p, depth, isFolder: false, isShut: false }));
    };
    walk('', 0);
    return rows.map((r) => ({ key: r.p, name: r.p.split('/').pop(), pad: 8 + r.depth * 16 + 'px', isOpenFolder: r.isFolder && !r.isShut, isShutFolder: r.isFolder && r.isShut, isFile: !r.isFolder, pressed: s.at === r.p ? 'true' : 'false', fill: s.at === r.p ? '#DAE9EE' : 'transparent', weight: r.isFolder ? 600 : 500,
      pick: () => (r.isFolder ? this.setState({ at: r.p, closed: { ...s.closed, [r.p]: !r.isShut }, asking: '', wrong: '' }) : this.open(r.p)) }));
  }
  componentWillUnmount() { clearInterval(this.t); clearInterval(this.m); }
  still() { return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches; }
  train() {
    clearInterval(this.t);
    const net = this.state.kind === 'net', no = net ? 46 : 45, last = this.runs().find((r) => r.n === no).va.length;
    const end = { phase: 'done', checks: 4, round: last, trained: { ...this.state.trained, [no]: true }, pick: no, chosen: [no, ...this.state.chosen.filter((n) => n !== no)].slice(0, 4) };
    if (this.still()) return this.setState(end);
    this.setState({ phase: 'checking', checks: 0, round: 0 });
    let tick = 0;
    this.t = setInterval(() => {
      tick += 1;
      if (tick <= 16) return this.setState({ checks: Math.floor(tick / 4) });
      const round = (tick - 16) * (net ? 1 : 2);
      if (round >= last) { clearInterval(this.t); return this.setState(end); }
      this.setState({ phase: 'training', checks: 4, round });
    }, 90);
  }
  stop() { clearInterval(this.t); this.setState({ phase: 'ready', round: 0, checks: 0 }); }
  make() {
    clearInterval(this.m);
    if (this.still()) return this.setState({ version: 'made', making: 6 });
    this.setState({ version: 'making', making: 0 });
    this.m = setInterval(() => {
      const making = this.state.making + 1;
      if (making >= 6) clearInterval(this.m);
      this.setState({ making, version: making >= 6 ? 'made' : 'making' });
    }, 550);
  }
  colour(name, line) {
    const parts = [];
    const add = (t, c) => { if (t) parts.push({ t, c }); };
    const re = /\.py$/.test(name)
      ? /("""[^"]*"""|"[^"]*"|#.*$)|\b(import|as|def|return|from|for|in)\b|\b(\d[\d._]*)\b|\b([a-zA-Z_]+)(?=\()/g
      : /(#.*$|"[^"]*")|^(\s*[\w-]+:)|\b(\d[\d.]*)\b|()(?!)/g;
    let at = 0, m;
    while ((m = re.exec(line))) {
      add(line.slice(at, m.index), '#1B2B30');
      add(m[0], m[1] ? (m[0][0] === '#' ? '#56707A' : '#9A3B12') : m[2] ? '#0B5CAD' : m[3] ? '#0A6B3D' : '#6A3FB5');
      at = m.index + m[0].length;
      if (!m[0]) re.lastIndex += 1;
    }
    add(line.slice(at), '#1B2B30');
    return parts.length ? parts : [{ t: ' ', c: '#1B2B30' }];
  }
  renderVals() {
    const s = this.state, set = (x) => this.setState(x), ALL = this.runs(), NO = s.kind === 'net' ? 46 : 45, NOW = ALL.find((r) => r.n === NO), isTried = (n) => n < 45 || !!s.trained[n], SCRIPT = s.kind === 'net' ? 'training/network.py' : 'training/trees.py';
    const INKS = { 46: '#B02A6B', 45: '#257DE0', 44: '#C2500F', 41: '#00805F', 38: '#6A4CE2' };
    const pct = (v) => (v * 100).toFixed(1) + '%';
    const on = (is) => ({ fill: is ? '#003746' : '#FFFFFF', ink: is ? '#FFFFFF' : '#003746', edge: is ? '#003746' : '#BCD3DA', pressed: is ? 'true' : 'false' });
    const last = NOW.va.length, MOST = s.kind === 'net' ? 90 : 180, W = 560, H = 220, LO = 0.72, HI = 0.86;
    const path = (values, most) => values.map((v, i) => [v, i]).filter(([v]) => v >= LO).map(([v, i], j) => (j ? 'L' : 'M') + ((i / most) * W).toFixed(1) + ' ' + (H - ((Math.min(HI, Math.max(LO, v)) - LO) / (HI - LO)) * H).toFixed(1)).join('');
    const isBusy = s.phase === 'checking' || s.phase === 'training', isDone = s.phase === 'done';
    const seen = Math.max(1, Math.min(last, s.round));
    const list = ALL.filter((r) => isTried(r.n));
    const chosen = ALL.filter((r) => s.chosen.includes(r.n) && isTried(r.n));
    const best = Math.max(...list.map((r) => r.auc));
    const choose = (n) => () => set({ chosen: s.chosen.includes(n) ? (s.chosen.length > 1 ? s.chosen.filter((x) => x !== n) : s.chosen) : [...s.chosen, n] });
    const openCode = (n) => () => set({ from: n, kind: n === 46 ? 'net' : 'trees', phase: s.phase === 'done' ? 'ready' : s.phase, round: 0, checks: 0, file: 'nexus.yaml', at: 'nexus.yaml', tabs: s.tabs.includes('nexus.yaml') ? s.tabs : [...s.tabs, 'nexus.yaml'], step: 'code', isOpen: true, edited: false, files: { ...s.files, 'nexus.yaml': this.yaml(n) } });
    const startVersion = (n) => () => set({ pick: n, step: 'version', isMaking: true, version: 'none', making: 0, sent: false });
    const row = (r) => ({ key: 'r' + r.n, name: 'Run ' + r.n, n: r.n, ink: INKS[r.n], auc: pct(r.auc), loss: r.loss.toFixed(3), model: r.kind === 'net' ? 'Neural network' : 'Trees', what: r.kind === 'net' ? 'Neural network, ' + r.layers : 'Trees, depth ' + r.depth, depth: r.kind === 'net' ? 'Not used' : r.depth, layers: r.kind === 'net' ? r.layers : 'Not used', eta: r.kind === 'net' ? r.lr : r.eta, rounds: r.va.length,
      width: (((r.auc - 0.78) / 0.05) * 100).toFixed(0) + '%', isBest: r.auc === best, isNew: r.n > 44, isOn: s.chosen.includes(r.n), choose: choose(r.n), box: s.chosen.includes(r.n) ? INKS[r.n] : '#FFFFFF', edge: s.chosen.includes(r.n) ? INKS[r.n] : '#6B8C97',
      pressed: s.chosen.includes(r.n) ? 'true' : 'false', label: 'Compare run ' + r.n, openCode: openCode(r.n), makeIt: startVersion(r.n), line: path(r.va, 270), when: { 46: 'Just now', 45: 'Just now', 44: 'Yesterday, 17:20', 41: 'Yesterday, 12:05', 38: '25 Dec, 16:40' }[r.n] });
    const picked = ALL.find((r) => r.n === s.pick && isTried(r.n)) || ALL.find((r) => r.n === 44);
    const CHECKS = ['It runs', 'No passwords inside', 'Libraries are fixed', 'One result for each record'];
    const MAKING = ['Build the training set', 'Check the code', 'Train', 'Score the test records', 'Measure the KPIs', 'Check the limits'];
    const mark = (i, n, live) => (i < n ? { isDone: true, isNow: false, isWait: false, ink: '#0A6B3D' } : i === n && live ? { isDone: false, isNow: true, isWait: false, ink: '#003746' } : { isDone: false, isNow: false, isWait: true, ink: '#56707A' });
    const code = s.files[s.file] || '', lines = code.split('\n');
    const STEPS = [['code', '1. Code'], ['train', '2. Train'], ['compare', '3. Compare'], ['version', '4. Version']];
    const go = (step) => () => set({ step });
    const train = () => { set({ step: s.step === 'code' || s.step === 'version' || s.step === 'compare' ? 'train' : s.step }); this.train(); };
    const log = ['$ nexus train ' + SCRIPT, ...CHECKS.slice(0, s.checks).map((c) => 'check     ' + c + ': yes')];
    if (s.checks === 4 && s.round) { log.push('data      card-features v0003: 4,800 records to train, 1,200 to validate'); for (let r = 0; r < seen; r += s.kind === 'net' ? 12 : 25) log.push((s.kind === 'net' ? 'epoch ' : 'round ') + String(r).padStart(3) + '   AUC ' + pct(NOW.va[r]) + ' on validation data'); }
    if (isDone) log.push('finished  Run ' + NO + ', AUC ' + pct(NOW.auc) + ' on validation data. Kept in MLflow.');
    const test = picked.test, isMade = s.version === 'made';
    return {
      steps: STEPS.map(([id, name]) => ({ key: id, name, go: go(id), ...on(s.step === id) })),
      isCode: s.step === 'code', isTrain: s.step === 'train', isCompare: s.step === 'compare', isVersion: s.step === 'version', notCode: s.step !== 'code',
      panel: STEPS.slice(1).map(([id, name]) => ({ key: id, name: name.slice(3), go: go(id), ...on(s.step === id) })),
      goCode: go('code'), goTrain: go('train'), goCompare: go('compare'),
      tabs: s.tabs.map((p) => ({ key: p, name: p.split('/').pop(), title: p, open: () => this.open(p), closeLabel: 'Close ' + p, close: () => { const tabs = s.tabs.filter((x) => x !== p); if (tabs.length) set({ tabs, file: s.file === p ? tabs[tabs.length - 1] : s.file }); }, canClose: s.tabs.length > 1, pressed: s.file === p ? 'true' : 'false', fill: s.file === p ? '#FFFFFF' : 'transparent', top: s.file === p ? '#00707F' : 'transparent', weight: s.file === p ? 700 : 500 })),
      tree: this.tree(), isAsking: !!s.asking, draft: s.draft, setDraft: (e) => set({ draft: e.target.value, wrong: '' }), wrong: s.wrong, isWrong: !!s.wrong, save: (e) => this.save(e), cancel: () => set({ asking: '', wrong: '' }),
      newFile: () => set({ asking: 'file', draft: '', wrong: '', undo: null }), newFolder: () => set({ asking: 'folder', draft: '', wrong: '', undo: null }), rename: () => set({ asking: 'rename', draft: s.at.split('/').pop(), wrong: '', undo: null }), remove: () => this.remove(),
      askLabel: s.asking === 'rename' ? 'New name of ' + s.at.split('/').pop() : (s.asking === 'folder' ? 'New folder' : 'New file') + (() => { const d = s.folders.includes(s.at) ? s.at : this.parent(s.at); return d ? ' in ' + d : ''; })(), saveLabel: s.asking === 'rename' ? 'Rename' : 'Create',
      hasUndo: !!s.undo, undoText: s.undo ? s.undo.what.split('/').pop() + ' was deleted' : '', bringBack: () => { const { what, ...before } = s.undo; set({ ...before, undo: null }); },
      kinds: [['trees', 'Trees (XGBoost)'], ['net', 'Neural network']].map(([id, name]) => ({ key: id, name, go: () => { if (isBusy) return; const p = id === 'net' ? 'training/network.py' : 'training/trees.py', has = p in s.files; set({ kind: id, phase: 'ready', round: 0, checks: 0, ...(has ? { file: p, at: p, tabs: s.tabs.includes(p) ? s.tabs : [...s.tabs, p] } : {}), files: { ...s.files, 'nexus.yaml': this.yaml(id === 'net' ? 46 : 45) } }); }, ...on(s.kind === id) })),
      hasScript: SCRIPT in s.files, noScript: !(SCRIPT in s.files), missing: SCRIPT + ' is missing', runName: 'Run ' + NO, unit: s.kind === 'net' ? 'Epoch' : 'Round', liveMost: MOST,
      file: s.file, codeLabel: 'Code of ' + s.file, code, type: (e) => set({ edited: true, files: { ...s.files, [s.file]: e.target.value } }),
      lines: lines.map((l, i) => ({ key: 'l' + i, no: i + 1, parts: this.colour(s.file, l).map((x, j) => ({ ...x, key: 'p' + j })) })),
      codeHeight: lines.length * 22 + 'px', saved: s.edited ? 'Saved just now' : 'Saved',
      isBusy, isIdle: !isBusy, isDone, isReady: s.phase === 'ready', hasRun: s.phase !== 'ready', 
      train, trainHere: () => this.train(), stop: () => this.stop(), trainLook: s.trained[NO] ? 'second' : 'first', trainLabel: s.trained[NO] ? 'Train again' : 'Train',
      phase: { ready: 'Not started', checking: 'Checking the code', training: 'Training', done: 'Finished' }[s.phase], round: s.checks === 4 ? seen : 0, share: ((s.checks === 4 && s.round ? seen / last : 0) * 100).toFixed(0) + '%',
      liveVal: s.round ? path(NOW.va.slice(0, seen), MOST) || 'M0 0' : 'M0 0', liveTrain: s.round ? path(NOW.tr.slice(0, seen), MOST) || 'M0 0' : 'M0 0', nowVal: isDone ? pct(NOW.auc) : s.round ? pct(NOW.va[seen - 1]) : 'None yet', nowTrain: isDone ? pct(NOW.tauc) : s.round ? pct(NOW.tr[seen - 1]) : 'None yet',
      checks: CHECKS.map((name, i) => ({ key: name, name, ...mark(i, s.checks, isBusy) })),
      log: log.slice(-9).map((t, i) => ({ key: 'g' + i, t })),
      runs: list.map(row), chosen: chosen.map(row), count: list.length + ' trainings',
      pickName: 'Run ' + picked.n, picks: list.map((r) => ({ key: 'k' + r.n, name: 'Run ' + r.n, go: () => set({ pick: r.n, version: 'none', making: 0, sent: false }), ...on(picked.n === r.n) })),
      makeNow: () => this.make(), makePicked: startVersion(picked.n), isForm: s.version === 'none', isRunning: s.version !== 'none', isMade, note: s.note, setNote: (e) => set({ note: e.target.value }),
      making: MAKING.map((name, i) => ({ key: name, name, ...mark(i, s.making, s.version === 'making') })),
      results: [['AUC', pct(test.auc), 'Limit: 75.0% or more'], ['KS', pct(test.ks), 'Limit: 35.0% or more'], ['Gini', pct(test.gini), 'No limit'], ['Lift, top 10%', test.top_decile_lift.toFixed(2), 'No limit']].map(([name, value, limit]) => ({ key: name, name, value, limit })),
      people: ['raul', 'marta'].map((name) => ({ key: name, name, go: () => set({ approver: name }), ...on(s.approver === name) })), approver: s.approver, send: () => set({ sent: true }), isSent: s.sent, canSend: isMade && !s.sent,
      isOpen: s.isOpen, isClosed: !s.isOpen, open: () => set({ isOpen: true }), close: () => set({ isOpen: false }), fromName: 'Run ' + s.from,
      isMaking: s.isMaking, closeVersion: () => set({ isMaking: false }), notMaking: !s.isMaking,
    };
  }
}
