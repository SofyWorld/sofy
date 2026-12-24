-- sofy-reference：开源的词典、例句和古诗词（2026-11-03），由 build.mjs 生成数据。重建前先 DROP，所以整个库可以重复导入。
DROP TABLE IF EXISTS en_words;
DROP TABLE IF EXISTS exam_words;
DROP TABLE IF EXISTS ja_words;
DROP TABLE IF EXISTS ja_keys;
DROP TABLE IF EXISTS zh_words;
DROP TABLE IF EXISTS sentences_fts;
DROP TABLE IF EXISTS sentences;
DROP TABLE IF EXISTS poems_fts;
DROP TABLE IF EXISTS poems;

-- ECDICT：英文词、音标、中文释义、英文释义、考纲标记（zk gk cet4 cet6 ky toefl ielts gre）、词频名次、变形（过去式、复数……）。
CREATE TABLE en_words (word TEXT NOT NULL, phonetic TEXT, translation TEXT NOT NULL, definition TEXT, tags TEXT, rank INTEGER NOT NULL, exchange TEXT, collins INTEGER);
CREATE INDEX en_words_word ON en_words (word COLLATE NOCASE);
-- 每种考试的词，按常用程度排好名次：出题时从前往后挑。
CREATE TABLE exam_words (exam TEXT NOT NULL, position INTEGER NOT NULL, word TEXT NOT NULL, PRIMARY KEY (exam, position));
-- JMdict：一个词一行，写法和读法各一列；ja_keys 把每种写法、读法都指向这个词。
CREATE TABLE ja_words (id INTEGER PRIMARY KEY, kanji TEXT, kana TEXT NOT NULL, gloss TEXT NOT NULL, common INTEGER NOT NULL);
CREATE TABLE ja_keys (key TEXT NOT NULL, id INTEGER NOT NULL);
CREATE INDEX ja_keys_key ON ja_keys (key);
-- CC-CEDICT：简体、繁体（和简体一样时空着）、拼音、英文释义。
CREATE TABLE zh_words (simplified TEXT NOT NULL, traditional TEXT, pinyin TEXT NOT NULL, gloss TEXT NOT NULL);
CREATE INDEX zh_words_simplified ON zh_words (simplified);
-- Tatoeba：一对例句一行，lang 和 pair_lang 是 eng、cmn、jpn。
CREATE TABLE sentences (id INTEGER PRIMARY KEY, lang TEXT NOT NULL, text TEXT NOT NULL, pair_lang TEXT NOT NULL, pair TEXT NOT NULL, tatoeba_id INTEGER);
CREATE VIRTUAL TABLE sentences_fts USING fts5 (text, pair, content = 'sentences', content_rowid = 'id', tokenize = 'trigram');
-- chinese-poetry：全唐诗、宋词、元曲、诗经、楚辞、千家诗和几篇蒙学，正文转成了简体。famous 是名篇（三百首、千家诗、蒙学），搜的时候排前面。
CREATE TABLE poems (id INTEGER PRIMARY KEY, title TEXT NOT NULL, author TEXT, dynasty TEXT, collection TEXT, body TEXT NOT NULL, famous INTEGER NOT NULL);
CREATE INDEX poems_author ON poems (author);
CREATE VIRTUAL TABLE poems_fts USING fts5 (title, author, body, content = 'poems', content_rowid = 'id', tokenize = 'trigram');
