# 片目

每首诗词一个目录：`<词牌或诗体>-<题目>`，拼音小写，连字符。目录里的 `package.json` 用 `"runzhi"` 字段登记 id——URL `?film=<id>`、资源 `/assets/<id>/`、着色器 `<id>/…` 都用它。

| 目录 | id | 作品 | 状态 |
| --- | --- | --- | --- |
| [`busuanzi-yongmei`](busuanzi-yongmei) | yongmei | 卜算子·咏梅（1961） | 完成 |
| [`shiliuziling-sanshou`](shiliuziling-sanshou) | — | 十六字令三首（1934–1935） | 完成（独立的 Swift + Metal 工程） |
| `langtaosha-beidaihe` | langtaosha | 浪淘沙·北戴河（1954） | 未收录 |
| `dielianhua-dalishuyi` | dielianhua | 蝶恋花·答李淑一（1957） | 未收录 |
| `yiqine-loushanguan` | loushanguan | 忆秦娥·娄山关（1935） | 未收录 |
| `qijue-zengfu` | zengfu | 七绝·改西乡隆盛诗赠父亲（1910） | 未收录 |

未收录的几部，目录名先这样定。

`shiliuziling-sanshou` 不用水墨引擎，是独立的 Swift + Metal 套色木刻工程：没有 `package.json`，不登记 id，片场里也没有它。
