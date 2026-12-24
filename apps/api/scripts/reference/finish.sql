-- 数据都导完以后跑：把全文索引按表里的数据重建一遍。
INSERT INTO sentences_fts (sentences_fts) VALUES ('rebuild');
INSERT INTO poems_fts (poems_fts) VALUES ('rebuild');
