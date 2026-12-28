# Bibliography styles

Unmodified copies of BibTeX styles from TeX Live, interpreted by the BibTeX
emulator (`src/latex/bibtex/`). `scripts/make-bibtex-reference.sh` copies
them and records real bibtex's output for each, which the unit tests compare
against byte for byte. Do not edit these files: change the emulator instead.

| Style                                                                   | Source                                                                 | Licence                                                                                       |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `plainnat.bst`, `unsrtnat.bst`, `abbrvnat.bst`                          | natbib bundle, © 1993–2007 Patrick W. Daly                             | LaTeX Project Public License (LPPL)                                                           |
| `plain.bst`, `unsrt.bst`, `abbrv.bst`, `alpha.bst`                      | BibTeX 0.99b, © 1984–2010 Howard Trickey and Oren Patashnik            | Unlimited copying and redistribution permitted as long as unmodified (see each file's header) |
| `elsarticle-num.bst`, `elsarticle-num-names.bst`, `elsarticle-harv.bst` | elsarticle bundle, © 2007–2020 Elsevier Ltd                            | LaTeX Project Public License (LPPL) 1.2 or later                                              |
| `IEEEtran.bst`                                                          | IEEEtran bundle 1.14, © 2003–2015 Michael Shell                        | LaTeX Project Public License (LPPL) 1.3                                                       |
| `ACM-Reference-Format.bst`                                              | acmart bundle, by Nelson H. F. Beebe, Boris Veytsman and Gerald Murray | Public domain (see the file's header)                                                         |
| `apsrev4-2.bst`                                                         | REVTeX 4.2 bundle, American Physical Society                           | LaTeX Project Public License (LPPL)                                                           |
| `apacite.bst`                                                           | apacite bundle 6.03, © 1994–2013 Erik Meijer                           | LaTeX Project Public License (LPPL) 1.3 or later                                              |
| `splncs04.bst`                                                          | llncs bundle, © 1994–2007 Patrick W. Daly, by Maurizio Patrignani      | LaTeX Project Public License (LPPL)                                                           |

Each file's own header is its licence notice and is kept intact.
