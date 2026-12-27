# 用花萼和花瓣的长、宽预测鸢尾花种类
import matplotlib.pyplot as plt
from sklearn import ensemble as ens, linear_model, svm
from sklearn import discriminant_analysis as da
from sklearn import model_selection as ms
from sklearn.datasets import load_iris
from sklearn.naive_bayes import GaussianNB
from sklearn import neighbors as knn
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier

seed = 42
X, y = load_iris(return_X_y=True)
X_train, X_test, y_train, y_test = ms.train_test_split(
    X, y, test_size=0.2, stratify=y, random_state=seed
)
models = {
    "Logistic": linear_model.LogisticRegression(),
    "Ridge": linear_model.RidgeClassifier(),
    "LDA": da.LinearDiscriminantAnalysis(),
    "QDA": da.QuadraticDiscriminantAnalysis(),
    "Gaussian NB": GaussianNB(),
    "Centroid": knn.NearestCentroid(),
    "KNN": knn.KNeighborsClassifier(n_neighbors=5),
    "Linear SVM": svm.LinearSVC(dual=False),
    "RBF SVM": svm.SVC(kernel="rbf"),
    "Tree": DecisionTreeClassifier(random_state=seed),
    "Random forest": ens.RandomForestClassifier(random_state=seed),
    "Extra trees": ens.ExtraTreesClassifier(random_state=seed),
    "AdaBoost": ens.AdaBoostClassifier(random_state=seed),
    "Gradient boost": ens.GradientBoostingClassifier(random_state=seed),
    "MLP": MLPClassifier(hidden_layer_sizes=(16,),
                         solver="lbfgs", max_iter=2000,
                         random_state=seed),
}

# 所有模型共用相同的五折，每折单独拟合标准化参数
cv = ms.StratifiedKFold(5, shuffle=True, random_state=seed)
scores = {}
for name, model in models.items():
    pipe = make_pipeline(StandardScaler(), model)
    scores[name] = ms.cross_val_score(
        pipe, X_train, y_train, cv=cv, scoring="accuracy"
    ) * 100


# 均值高者优先，同分取标准差小的，再按登记顺序
def selection_key(name):
    fold = scores[name]
    return -round(fold.mean(), 8), round(fold.std(), 8)


rank = sorted(scores, key=selection_key)
best = rank[0]
final = make_pipeline(StandardScaler(), models[best])
final.fit(X_train, y_train)
accuracy = final.score(X_test, y_test)
print(f"入选 {best}    五折均值 {scores[best].mean():.1f}%    测试准确率 {accuracy:.1%}")

# 横线为五折的最低和最高值，圆点为平均值
fig, ax = plt.subplots(figsize=(6, 5.2), layout="constrained")
for i, name in enumerate(rank):
    fold = scores[name]
    color = "#087466" if name == best else "#597BA4"
    ax.hlines(i, fold.min(), fold.max(), color, lw=3, alpha=0.28)
    ax.scatter(fold.mean(), i, s=46, color=color, zorder=3)
    ax.text(1.03, i, f"{fold.mean():.1f}%", color=color,
            transform=ax.get_yaxis_transform(), va="center")
ax.set_yticks(range(len(rank)), rank)
ax.set_ylim(len(rank) - 0.5, -0.5)
ax.set_xlabel("Validation accuracy (%)")
ax.set_title(f"Iris  /  {len(models)} models  /  5-fold CV", loc="left", pad=10)
ax.grid(axis="x", alpha=0.2)
ax.spines[:].set_visible(False)
ax.tick_params(length=0)
plt.show()
