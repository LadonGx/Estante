# Import fixtures

Every file in this folder is self-made by `make-fixtures.mjs` (solid-color PNG pages, hand-written
ZIP/EPUB/PDF and WinRAR-made `.cbr` archives). No third-party works are included.

## Regenerate

```sh
node apps/web/src/features/import/__fixtures__/make-fixtures.mjs
```

The script writes the outputs next to itself. It uses Node built-ins only, except for the `.cbr`
files: on Windows they are created with WinRAR's CLI at `C:/Program Files/WinRAR/Rar.exe`
(`Rar.exe a -ep1 -idq …`; `encrypted.cbr` uses the password `teste`). Outside Windows, remove or
skip the `.cbr` steps and keep the committed outputs.

## Files

PNG pages are 60×90 solid RGB; each page has its own color so the order can be checked.

| File | What it tests | Key metadata / page colors |
| --- | --- | --- |
| `series-vol1.cbz` | CBZ metadata + cover; natural sort (`page1`, `page2`, `page10`); junk entries (`__MACOSX/`, `.DS_Store`) ignored; entries deliberately unsorted in the archive | `Series`: `Coleção Teste`, `Number`: 1, `Volume`: 1, `Title`: `O Começo`, `Writer`: `Ana Lima, Bruno Reis`, `Summary`: `Uma história de teste.`, `Genre`: `Aventura, Humor`, `Year`: 2020, `Manga`: `No`. `page1.png` `#DC2828` red, `page2.png` `#28A03C` green, `page10.png` `#2850DC` blue |
| `series-vol3.cbz` | Grouping with vol. 1 after series normalization (trim, collapse spaces, lowercase, strip accents) | `Series`: `  colecao   TESTE `, `Number`: 3, `Volume`: 3, `Writer`: `Outra Pessoa`, `Summary`: `Resumo do volume 3.`, `Year`: 2023, `Manga`: `No` (no `Title`). `p1.png` `#E08020` orange, `p2.png` `#8020C0` purple |
| `no-comicinfo.cbz` | Missing `ComicInfo.xml`: batch kind selector (HQ/Mangá) and file-name title | Pages `01.png`, `02.png` only; `01.png` `#209090` teal, `02.png` `#D8C020` yellow |
| `manga-rtl.cbz` | `Manga: YesAndRightToLeft` → kind `manga`; no `Series` → standalone work | `Title`: `Mangá Avulso`, `Manga`: `YesAndRightToLeft`. `001.png` `#D040A0` pink, `002.png` `#805020` brown |
| `series-vol1.cbr` | CBR → CBZ conversion; same pages in the same order and same metadata as `series-vol1.cbz` | Same three pages (`page1.png`, `page2.png`, `page10.png`) and same `ComicInfo.xml`. RAR5 archive (WinRAR default) |
| `encrypted.cbr` | Encrypted RAR → clear error; password is `teste` | RAR containing only `page1.png` (`#DC2828` red), encrypted with `-pteste` |
| `corrupt.cbr` | Corrupt RAR → clear error | RAR magic (`Rar!\x1a\x07\x00`, 7 bytes) followed by 200 bytes of `0xAB` |
| `book.epub` | EPUB 3 metadata, authors, description, series, cover | `Title`: `Um Livro de Teste`, creators `Carla Souza`, `Diego Alves`, `Description`: `Descrição do livro de teste.`, `Language`: `pt-BR`, series `Saga Teste` position 2 (`belongs-to-collection`), `OEBPS/cover.png` `#466E96` slate blue |
| `book-epub2.epub` | EPUB 2 metadata, series via `calibre:series`, cover via `<meta name="cover">`, NCX | `Title`: `Outro Livro`, creator `Eva Martins`, `calibre:series` `Saga Teste`, `calibre:series_index` 1, cover item `cover-img` (`OEBPS/cover.png` `#96466E` plum) |
| `document.pdf` | PDF metadata + 2 pages (Letter 612×792); page 1 draws a blue rectangle, page 2 is empty | `Title`: `Documento de Teste`, `Author`: `Autora Exemplo`; PDF 1.4, correct `xref` offsets |
| `pdf-renamed.cbz` | Format detected by magic bytes, not extension | Byte-identical copy of `document.pdf` |
| `unsupported.cbz` | Unknown magic bytes → unsupported error | 33 bytes of UTF-8 text `isto não é um arquivo suportado` |

`series-vol1.cbz` entry order is `page10.png`, `page1.png`, `page2.png`, `__MACOSX/._page1.png`,
`.DS_Store`, `ComicInfo.xml`; the natural order of its pages is `page1`, `page2`, `page10`.
