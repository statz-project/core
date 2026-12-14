// @ts-check

export const DEFAULT_LANG = 'en_us';

const LANGUAGE_ALIASES = {
  pt: 'pt_br',
  'pt-br': 'pt_br',
  en: 'en_us',
  'en-us': 'en_us',
  es: 'es_es',
  'es-es': 'es_es'
};

const MESSAGES = {
  "pt_br": {
    "table": {
      "title": "Tabela",
      "columns": {
        "variable": "Variável",
        "description": "Descrição",
        "group": "Grupo",
        "pValue": "p-valor",
        "groupA": "Grupo A",
        "groupB": "Grupo B",
        "significant": "Significativo",
        "oddsRatio": "Odds Ratio",
        "riskRatio": "Risk Ratio",
        "ciLevel": "IC {level}%"
      },
      "effectSizes": {
        "ref": "Ref"
      },
      "missing": "Não informado",
      "missingValue": "—",
      "legends": {
        "residualGreaterSymbol": "†",
        "residualGreater": "Frequência maior que o esperado",
        "residualLowerSymbol": "*",
        "residualLower": "Frequência menor que o esperado",
        "percentByColumn": "Os percentuais referem-se ao total de cada coluna",
        "percentByRow": "Os percentuais referem-se ao total de cada linha",
        "percentByTotal": "Os percentuais referem-se ao total da tabela",
        "percentTotalFull": "Os percentuais consideram todos os registros, incluindo ausentes",
        "percentTotalValid": "Os percentuais consideram todos os registros válidos"
      },
      "missmap": {
        "missingHeader": "Ausentes",
        "cellTitle": "obs {range}: {count} ausentes ({percent}%)",
        "cellTitleFull": "Ausentes: obs {range}"
      },
      "crosstab": {
        "noteTruncated": "{label}: exibindo os {shown} níveis mais frequentes de {total}"
      }
    },
    "binary": {
      "yes": "Sim",
      "no": "Não"
    },
    "columnTypes": {
      "q": "qualitativa",
      "n": "numérica",
      "l": "lista"
    },
      "warnings": {
        "summarizeFailure": "Erro ao resumir “{label}” em “{context}”",
        "pairedMixedTypes": "Análise pareada requer respostas do mesmo tipo; obteve {types}.",
        "pairedNonBinaryQ": "Análise pareada qualitativa requer níveis binários; obteve {levels} níveis.",
        "pairedListNotSupported": "Análise pareada para respostas de tipo lista ainda não é suportada.",
        "pairedTooFewMomentos": "Análise pareada requer ao menos 2 momentos.",
        "llSubsetRequired": "Análise lista × lista requer um subconjunto de itens tanto na preditora quanto na resposta.",
        "multiDbMissingResponse": "A resposta “{label}” não está presente em todos os bancos de dados das preditoras.",
        "pairedMultiDbNotAllowed": "Análise pareada requer todas as respostas do mesmo banco de dados."
      },
      "mapping": {
        "invalid": "Mapeamento inválido para “{label}”",
        "multiple": "Múltiplas correspondências para “{label}”",
        "nomatch": "Nenhuma correspondência para “{label}”",
        "old_dropped": "Coluna antiga “{label}” não mapeada e será removida"
      },
      "errors": {
        "stdlibNotLoaded": "Erro: stdlib não carregado",
        "calculationFailed": "Erro no cálculo"
      },
    "options": {
      "lang": { "label": "Idioma", "description": "Idioma de rótulos e mensagens." },
      "mode": { "label": "Modo", "description": "Renderizar como tabela ou como gráfico." },
      "alpha": { "label": "Alfa", "description": "Limiar de significância p-valor (default 0,05)." },
      "adjust_kruskal": { "label": "Ajuste pós-hoc (Kruskal)", "description": "Correção de múltiplas comparações para Dunn." },
      "stat_options_numeric": { "label": "Estatísticas (univariado)", "description": "Quais estatísticas calcular para variáveis numéricas isoladas." },
      "stat_options_by_group": { "label": "Estatísticas (por grupo)", "description": "Quais estatísticas calcular para numéricas agrupadas por uma qualitativa." },
      "include_missing": { "label": "Incluir ausentes", "description": "Mostrar valores ausentes (NA) como categoria nas tabelas descritivas. Desligado, os percentuais consideram só os registros válidos." },
      "symbol_style": { "label": "Estilo dos símbolos", "description": "Numérico (¹²³) ou alfabético (ᵃᵇᶜ) para identificar testes na legenda." },
      "percent_by": { "label": "Porcentagem por", "description": "Base dos percentuais em tabelas de contingência: total de cada coluna, de cada linha, ou da tabela inteira.",
        "chartLabel": "Agrupar por", "chartDescription": "Define os grupos do gráfico e a base dos percentuais — é sempre o grupo que soma 100%. “Coluna” agrupa pela variável resposta (que vai ao eixo de categorias) e “Linha” agrupa pela preditora; “Total” usa o total geral e mantém a preditora no eixo." },
      "label_list_with_column": { "label": "Contextualizar itens de lista", "description": "Prefixar cada item expandido com o rótulo da sua coluna e, quando a outra variável também distingue as seções, compôr o cabeçalho com as duas. Desligue quando os rótulos sozinhos já forem inequívocos." },
      "with_residuals": { "label": "Mostrar resíduos", "description": "Símbolos para células com resíduos padronizados |z|>1,96 em testes χ² significativos." },
      "with_effect_sizes": { "label": "Mostrar tamanho de efeito", "description": "Calcular e exibir Odds Ratio ou Risk Ratio com IC 95% nas tabelas 2×2." },
      "effect_size_type": { "label": "Tamanho de efeito", "description": "Odds Ratio (default) ou Risk Ratio nas tabelas 2×2." },
      "residual_symbols": { "label": "Símbolos de resíduo", "description": "Caracteres para resíduos maiores e menores que o esperado." },
      "missing_label": { "label": "Rótulo de ausentes", "description": "Texto exibido para a categoria de valores ausentes." },
      "yes_label": { "label": "Rótulo \"Sim\"", "description": "Texto da categoria positiva ao expandir listas em binários." },
      "no_label": { "label": "Rótulo \"Não\"", "description": "Texto da categoria negativa ao expandir listas em binários." },
      "binary_min_count": { "label": "Contagem mínima por item", "description": "Itens de lista com contagem abaixo deste limiar são ignorados na expansão binária." },
      "chart_theme": { "label": "Tema de cores", "description": "Paleta aplicada aos gráficos. Os primeiros temas são tons de uma cor só; os últimos combinam matizes distintos, mais legíveis quando há muitas séries na legenda." },
      "chart_point_size": { "label": "Tamanho do ponto", "description": "Raio dos marcadores em scatter e gráficos de pontos individuais." },
      "chart_show_boxplot": { "label": "Mostrar boxplot", "description": "Sobrepor boxplot em gráficos numéricos." },
      "chart_show_points": { "label": "Mostrar pontos", "description": "Exibir a camada de pontos individuais com a linha de tendência central (média ou mediana)." },
      "chart_central_tendency": { "label": "Tendência central", "description": "Linha exibida sobre os pontos: média (padrão) ou mediana (preferível para distribuições assimétricas)." },
      "chart_label_format": { "label": "Formato dos rótulos", "description": "Mostrar contagem, porcentagem ou ambos nas barras — ou nenhum rótulo, deixando a leitura para os eixos." },
      "chart_paired_show_lines": { "label": "Linhas individuais (pareado)", "description": "Conectar pontos do mesmo indivíduo entre momentos em análise pareada." },
      "chart_likert_enabled": { "label": "Modo Likert", "description": "Quando todas as preditoras são qualitativas com os mesmos níveis, gerar um único gráfico empilhado horizontal." },
      "chart_title_wrap": { "label": "Quebra do rótulo da variável", "description": "Quebrar o rótulo da variável nos títulos dos eixos a cada N palavras." },
      "chart_bar_orientation": { "label": "Orientação das barras", "description": "Automática: vertical, passando a horizontal quando há muitas categorias ou rótulos largos. Vertical ou Horizontal forçam a orientação." },
      "chart_width_mode": { "label": "Largura dos gráficos", "description": "Automática: dois gráficos por linha. Largura total: um gráfico por linha, ocupando toda a largura do elemento." },
      "chart_x_label_wrap": { "label": "Quebra dos rótulos de categoria", "description": "Quebrar os rótulos das categorias a cada N palavras." , "likertLabel": "Quebra dos rótulos das variáveis", "likertDescription": "Quebrar o rótulo de cada variável do eixo a cada N palavras."},
      "chart_include_zero": { "label": "Eixos numéricos incluem zero", "description": "Forçar os eixos numéricos a começar em zero." },
      "chart_interactive": { "label": "Gráfico interativo", "description": "Habilitar zoom, arrasto de eixos e cursor de dados no gráfico renderizado. Desabilitado por padrão (gráfico estático)." },
      "chart_show_title": { "label": "Exibir título principal", "description": "Mostrar o rótulo da(s) variável(is) acima de cada gráfico." },
      "chart_show_xaxis_title": { "label": "Exibir título do eixo X", "description": "Mostrar o rótulo do eixo X no gráfico." },
      "chart_show_yaxis_title": { "label": "Exibir título do eixo Y", "description": "Mostrar o rótulo do eixo Y." },
      "chart_legend_position": { "label": "Posição da legenda", "description": "Onde renderizar a legenda em gráficos multi-série: topo, direita ou base." },
      "chart_show_legend_title": { "label": "Exibir título da legenda", "description": "Mostrar o rótulo da variável de agrupamento acima das entradas da legenda; desabilite quando os níveis já forem auto-explicativos (ex: 'óbito/alta')." },
      "chart_legend_title_wrap": { "label": "Quebra do título da legenda", "description": "Quebrar o título da legenda a cada N palavras." },
      "chart_legend_labels_wrap": { "label": "Quebra das entradas da legenda", "description": "Quebrar cada entrada (nome de série) da legenda a cada N palavras." }
    },
    "report": {
      "elementCaption": "Elemento {n}",
      "tableCaption": "Tabela {n}",
      "chartCaption": "Gráfico {n}",
      "pending": "Análise pendente",
      "empty": "Este relatório ainda não tem elementos."
    },
    "help": {
      "topics": {
        "tukey": { "label": "Tukey" },
        "gamesHowell": { "label": "Games-Howell" },
        "dunn": { "label": "Dunn" },
        "pValue": { "label": "p-valor" },
        "nullHypothesis": { "label": "Hipótese nula" },
        "smallSample": { "label": "Amostra pequena" },
        "normality": { "label": "Normalidade" },
        "homoscedasticity": { "label": "Homocedasticidade" },
        "multipleComparisons": { "label": "Comparações múltiplas" },
        "confidenceInterval": { "label": "Intervalo de confiança" },
        "effectSize": { "label": "Tamanho de efeito" },
        "standardizedResiduals": { "label": "Resíduos" },
        "listExpansion": { "label": "Variáveis de lista" },
        "frequencyPercent": { "label": "Frequência e %" }
      }
    },
    "chart": {
      "axisLabels": {
        "count": "Contagem",
        "value": "Valor",
        "moment": "Momento"
      }
    },
    "posthoc": {
      "title": "Comparações múltiplas significativas",
      "comparisonEntry": "Comparações significativas para “{predictor}”: {comparisons}",
      "comparisonPair": "“{groupA}” <i>versus</i> “{groupB}” (p{pValue})",
      "significantSymbol": "✔"
    },
    "variants": {
      "warnings": {
        "searchReplace": "Buscar e substituir: {details}",
        "numericCoercionReplacements": "Conversão numérica: substituições {details}{extra}",
        "numericCoercionRemovedRows": "Conversão numérica: linhas removidas {details}{extra}",
        "transformSkipped": "Transformação “{fn}” ignorou linhas: {details}{extra}",
        "cutNoNumeric": "Classificação: nenhum valor numérico para agrupar.",
        "cutInvalidIntervals": "Classificação: não foi possível gerar intervalos válidos.",
        "cutOutsideValues": "Classificação: {count} valores fora dos intervalos definidos.",
        "moreSuffix": " (e mais {count})",
        "cascadeDeleted": "Variante “{label}” também foi removida (cascade) porque dependia da variante deletada."
      },
      "templates": {
        "search_replace": {
          "q": "Buscar e substituir níveis",
          "l": "Buscar e substituir valores"
        },
        "merge_levels": {
          "q": "Mesclar níveis",
          "l": "Mesclar valores"
        },
        "subset": "Manter subconjunto",
        "fill_missing": "Preencher células vazias",
        "sort_frequency": "Ordenar por frequência",
        "sort_levels": "Ordenar níveis",
        "ordinal_scores": "Forçar para numérico",
        "coerce_numeric": "Forçar numérico",
        "cut_intervals": "Dividir em intervalos",
        "transform": "Aplicar transformação"
      }
    },
    "tests": {
      "fisherExact": "Teste exato de Fisher",
      "chiSquare": "Qui-quadrado",
      "anova": "ANOVA",
      "welchAnova": "ANOVA de Welch",
      "kruskalWallis": "Kruskal-Wallis",
      "mannWhitney": "Mann-Whitney",
      "tStudent": "t de Student",
      "pearson": "Correlação de Pearson",
      "spearman": "Correlação de Spearman",
      "pairedT": "t pareado",
      "wilcoxonSigned": "Wilcoxon (postos com sinais)",
      "mcnemar": "McNemar",
      "cochranQ": "Q de Cochran",
      "friedman": "Friedman"
    },
    "popupVariables": {
      "warnings": {
        "pairedNeedsMomentos": "Análise pareada precisa de 2 ou mais respostas deste banco de dados.",
        "pairedSameDbRequired": "Análise pareada requer todas as respostas do mesmo banco de dados.",
        "singleResponseRequired": "Apenas uma resposta é permitida para análise inferencial.",
        "pairedNoPredictors": "Análise pareada não usa preditoras.",
        "predictorRequired": "Selecione ao menos uma preditora."
      }
    },
    "stats": {
      "labels": {
        "min": "Mínimo",
        "max": "Máximo",
        "range": "Amplitude",
        "mean_sd": "Média ± DP",
        "median_iqr": "Mediana ± IQR",
        "mode": "Moda",
        "n": "n",
        "n_missing": "Valores ausentes"
      }
    },
    "import": {
      "warnings": {
        "numericCoerced": "linha {row}: {original} → {parsed}",
        "numericDropped": "linha {row}: {original} (não numérico)"
      }
    }
  },
  "en_us": {
    "table": {
      "title": "Table",
      "columns": {
        "variable": "Variable",
        "description": "Description",
        "group": "Group",
        "pValue": "p-value",
        "groupA": "Group A",
        "groupB": "Group B",
        "significant": "Significant",
        "oddsRatio": "Odds Ratio",
        "riskRatio": "Risk Ratio",
        "ciLevel": "{level}% CI"
      },
      "effectSizes": {
        "ref": "Ref"
      },
      "missing": "Not informed",
      "missingValue": "—",
      "legends": {
        "residualGreaterSymbol": "†",
        "residualGreater": "Frequency higher than expected",
        "residualLowerSymbol": "*",
        "residualLower": "Frequency lower than expected",
        "percentByColumn": "Percentages refer to the total of each column",
        "percentByRow": "Percentages refer to the total of each row",
        "percentByTotal": "Percentages refer to the table total",
        "percentTotalFull": "Percentages consider all records, including missing values",
        "percentTotalValid": "Percentages consider all valid records"
      },
      "missmap": {
        "missingHeader": "Missing",
        "cellTitle": "obs {range}: {count} missing ({percent}%)",
        "cellTitleFull": "Missing: obs {range}"
      },
      "crosstab": {
        "noteTruncated": "{label}: showing the {shown} most frequent levels of {total}"
      }
    },
    "binary": {
      "yes": "Yes",
      "no": "No"
    },
    "columnTypes": {
      "q": "qualitative",
      "n": "numeric",
      "l": "list"
    },
      "warnings": {
        "summarizeFailure": "Error summarizing “{label}” in “{context}”",
        "pairedMixedTypes": "Paired analysis requires responses of the same type; got {types}.",
        "pairedNonBinaryQ": "Qualitative paired analysis requires binary levels; got {levels} levels.",
        "pairedListNotSupported": "Paired analysis for list-type responses is not yet supported.",
        "pairedTooFewMomentos": "Paired analysis requires at least 2 momentos.",
        "llSubsetRequired": "List × list analysis requires a subset of items in both predictor and response.",
        "multiDbMissingResponse": "Response “{label}” is not present in every database used by predictors.",
        "pairedMultiDbNotAllowed": "Paired analysis requires all responses from the same database."
      },
      "mapping": {
        "invalid": "Invalid mapping for “{label}”",
        "multiple": "Multiple matches for “{label}”",
        "nomatch": "No match for “{label}”",
        "old_dropped": "Old column “{label}” not mapped and will be dropped"
      },
      "errors": {
        "stdlibNotLoaded": "Error: stdlib not loaded",
        "calculationFailed": "Calculation error"
      },
    "options": {
      "lang": { "label": "Language", "description": "Language for labels and messages." },
      "mode": { "label": "Mode", "description": "Render as table or as chart." },
      "alpha": { "label": "Alpha", "description": "p-value significance threshold (default 0.05)." },
      "adjust_kruskal": { "label": "Post-hoc adjustment (Kruskal)", "description": "Multiple-comparison correction for Dunn pairwise tests." },
      "stat_options_numeric": { "label": "Statistics (univariate)", "description": "Which statistics to compute for standalone numeric variables." },
      "stat_options_by_group": { "label": "Statistics (by group)", "description": "Which statistics to compute for numeric variables grouped by a qualitative." },
      "include_missing": { "label": "Include missing", "description": "Show missing values (NA) as a category in descriptive tables. Off, the percentages consider the valid records only." },
      "symbol_style": { "label": "Symbol style", "description": "Numeric (¹²³) or alphabetic (ᵃᵇᶜ) for identifying tests in the legend." },
      "percent_by": { "label": "Percent by", "description": "Denominator for percentages in contingency tables: each column total, each row total, or the table total.",
        "chartLabel": "Group by", "chartDescription": "Sets the chart's groups and the percentage denominator at once — the group is always what adds up to 100%. “Column” groups by the response (which moves to the category axis) and “Row” groups by the predictor; “Total” uses the grand total and keeps the predictor on the axis." },
      "label_list_with_column": { "label": "Contextualize list items", "description": "Prefix each expanded item with its column label and, when the opposite variable also distinguishes the sections, compose the header from both. Turn it off when the bare labels are already unambiguous." },
      "with_residuals": { "label": "Show residuals", "description": "Symbols for cells with standardized residuals |z|>1.96 in significant χ² tests." },
      "with_effect_sizes": { "label": "Show effect size", "description": "Compute and display Odds Ratio or Risk Ratio with 95% CI in 2×2 tables." },
      "effect_size_type": { "label": "Effect size", "description": "Odds Ratio (default) or Risk Ratio in 2×2 tables." },
      "residual_symbols": { "label": "Residual symbols", "description": "Characters for higher- and lower-than-expected residuals." },
      "missing_label": { "label": "Missing label", "description": "Text shown for the missing-values category." },
      "yes_label": { "label": "\"Yes\" label", "description": "Text for the positive category when expanding lists into binaries." },
      "no_label": { "label": "\"No\" label", "description": "Text for the negative category when expanding lists into binaries." },
      "binary_min_count": { "label": "Minimum count per item", "description": "List items with count below this threshold are dropped during binary expansion." },
      "chart_theme": { "label": "Color theme", "description": "Palette applied to charts. The first themes are shades of a single colour; the last ones combine distinct hues, which read better when the legend has many series." },
      "chart_point_size": { "label": "Point size", "description": "Marker radius in scatter and individual-values charts." },
      "chart_show_boxplot": { "label": "Show boxplot", "description": "Overlay a boxplot in numeric charts." },
      "chart_show_points": { "label": "Show points", "description": "Draw the individual-points layer with the central-tendency crossbar (mean or median)." },
      "chart_central_tendency": { "label": "Central tendency", "description": "Crossbar drawn over the points: mean (default) or median (preferred for skewed distributions)." },
      "chart_label_format": { "label": "Label format", "description": "Show count, percentage, or both on the bars — or no label at all, leaving the reading to the axes." },
      "chart_paired_show_lines": { "label": "Subject lines (paired)", "description": "Connect each subject's points across moments in paired analyses." },
      "chart_likert_enabled": { "label": "Likert mode", "description": "When all predictors are qualitative with the same levels, produce a single horizontal stacked chart." },
      "chart_title_wrap": { "label": "Variable label wrap", "description": "Wrap the variable label in axis titles every N words." },
      "chart_bar_orientation": { "label": "Bar orientation", "description": "Auto: vertical, switching to horizontal when there are many categories or wide labels. Vertical or Horizontal force it." },
      "chart_width_mode": { "label": "Chart width", "description": "Auto: two charts per row. Full width: one chart per row, spanning the whole element." },
      "chart_x_label_wrap": { "label": "Category label wrap", "description": "Wrap category labels every N words." , "likertLabel": "Variable label wrapping", "likertDescription": "Break each variable label on the axis every N words."},
      "chart_include_zero": { "label": "Numeric axes include zero", "description": "Force the numeric axes to start at zero." },
      "chart_interactive": { "label": "Interactive chart", "description": "Enable zoom, axis drag, and data cursor on the rendered chart. Disabled by default (static chart)." },
      "chart_show_title": { "label": "Show main title", "description": "Show the variable label(s) above each chart." },
      "chart_show_xaxis_title": { "label": "Show X-axis title", "description": "Show the X-axis title on the chart." },
      "chart_show_yaxis_title": { "label": "Show Y-axis title", "description": "Show the Y-axis title." },
      "chart_legend_position": { "label": "Legend position", "description": "Where to render the legend on multi-series charts: top, right or bottom." },
      "chart_show_legend_title": { "label": "Show legend title", "description": "Show the grouping-variable label above the legend entries; disable when levels are self-explanatory (e.g., 'alive/dead')." },
      "chart_legend_title_wrap": { "label": "Legend title wrap", "description": "Wrap the legend title every N words." },
      "chart_legend_labels_wrap": { "label": "Legend entries wrap", "description": "Wrap each legend entry (trace name) every N words." }
    },
    "report": {
      "elementCaption": "Element {n}",
      "tableCaption": "Table {n}",
      "chartCaption": "Chart {n}",
      "pending": "Analysis pending",
      "empty": "This report has no elements yet."
    },
    "help": {
      "topics": {
        "tukey": { "label": "Tukey" },
        "gamesHowell": { "label": "Games-Howell" },
        "dunn": { "label": "Dunn" },
        "pValue": { "label": "p-value" },
        "nullHypothesis": { "label": "Null hypothesis" },
        "smallSample": { "label": "Small sample" },
        "normality": { "label": "Normality" },
        "homoscedasticity": { "label": "Homoscedasticity" },
        "multipleComparisons": { "label": "Multiple comparisons" },
        "confidenceInterval": { "label": "Confidence interval" },
        "effectSize": { "label": "Effect size" },
        "standardizedResiduals": { "label": "Residuals" },
        "listExpansion": { "label": "List variables" },
        "frequencyPercent": { "label": "Frequency and %" }
      }
    },
    "chart": {
      "axisLabels": {
        "count": "Count",
        "value": "Value",
        "moment": "Moment"
      }
    },
    "posthoc": {
      "title": "Significant multiple comparisons",
      "comparisonEntry": "Significant comparisons for “{predictor}”: {comparisons}",
      "comparisonPair": "“{groupA}” <i>versus</i> “{groupB}” (p{pValue})",
      "significantSymbol": "✔"
    },
    "variants": {
      "warnings": {
        "searchReplace": "Search & replace: {details}",
        "numericCoercionReplacements": "Numeric coercion replacements: {details}{extra}",
        "numericCoercionRemovedRows": "Numeric coercion removed rows: {details}{extra}",
        "transformSkipped": "Transform “{fn}” skipped rows: {details}{extra}",
        "cutNoNumeric": "Cut: no numeric values to bin.",
        "cutInvalidIntervals": "Cut: unable to build valid intervals.",
        "cutOutsideValues": "Cut: {count} values outside defined breaks.",
        "moreSuffix": " (and {count} more)",
        "cascadeDeleted": "Variant “{label}” was also removed (cascade) because it depended on the deleted variant."
      },
      "templates": {
        "search_replace": {
          "q": "Search & replace levels",
          "l": "Search & replace values"
        },
        "merge_levels": {
          "q": "Merge levels",
          "l": "Merge values"
        },
        "subset": "Keep subset",
        "fill_missing": "Fill empty cells",
        "sort_frequency": "Sort by frequency",
        "sort_levels": "Sort levels",
        "ordinal_scores": "Force to numeric",
        "coerce_numeric": "Force numeric",
        "cut_intervals": "Cut into intervals",
        "transform": "Apply transform"
      }
    },
    "tests": {
      "fisherExact": "Fisher’s exact test",
      "chiSquare": "Chi-square",
      "anova": "ANOVA",
      "welchAnova": "Welch’s ANOVA",
      "kruskalWallis": "Kruskal–Wallis",
      "mannWhitney": "Mann–Whitney",
      "tStudent": "Student’s t-test",
      "pearson": "Pearson correlation",
      "spearman": "Spearman correlation",
      "pairedT": "Paired t-test",
      "wilcoxonSigned": "Wilcoxon signed-rank",
      "mcnemar": "McNemar",
      "cochranQ": "Cochran’s Q",
      "friedman": "Friedman"
    },
    "popupVariables": {
      "warnings": {
        "pairedNeedsMomentos": "Paired analysis needs 2 or more responses from this database.",
        "pairedSameDbRequired": "Paired analysis requires all responses from the same database.",
        "singleResponseRequired": "Only one response is allowed for inferential analysis.",
        "pairedNoPredictors": "Paired analysis does not use predictors.",
        "predictorRequired": "Select at least one predictor."
      }
    },
    "stats": {
      "labels": {
        "min": "Minimum",
        "max": "Maximum",
        "range": "Range",
        "mean_sd": "Mean ± SD",
        "median_iqr": "Median ± IQR",
        "mode": "Mode",
        "n": "n",
        "n_missing": "Missing values"
      }
    },
    "import": {
      "warnings": {
        "numericCoerced": "row {row}: {original} → {parsed}",
        "numericDropped": "row {row}: {original} (not numeric)"
      }
    }
  },
  "es_es": {
    "table": {
      "title": "Tabla",
      "columns": {
        "variable": "Variable",
        "description": "Descripción",
        "group": "Grupo",
        "pValue": "Valor p",
        "groupA": "Grupo A",
        "groupB": "Grupo B",
        "significant": "Significativo",
        "oddsRatio": "Odds Ratio",
        "riskRatio": "Risk Ratio",
        "ciLevel": "IC {level}%"
      },
      "effectSizes": {
        "ref": "Ref"
      },
      "missing": "No informado",
      "missingValue": "—",
      "legends": {
        "residualGreaterSymbol": "†",
        "residualGreater": "Frecuencia mayor de la esperada",
        "residualLowerSymbol": "*",
        "residualLower": "Frecuencia menor de la esperada",
        "percentByColumn": "Los porcentajes se refieren al total de cada columna",
        "percentByRow": "Los porcentajes se refieren al total de cada fila",
        "percentByTotal": "Los porcentajes se refieren al total de la tabla",
        "percentTotalFull": "Los porcentajes consideran todos los registros, incluidos los ausentes",
        "percentTotalValid": "Los porcentajes consideran todos los registros válidos"
      },
      "missmap": {
        "missingHeader": "Ausentes",
        "cellTitle": "obs {range}: {count} ausentes ({percent}%)",
        "cellTitleFull": "Ausentes: obs {range}"
      },
      "crosstab": {
        "noteTruncated": "{label}: mostrando los {shown} niveles más frecuentes de {total}"
      }
    },
    "binary": {
      "yes": "Sí",
      "no": "No"
    },
    "columnTypes": {
      "q": "cualitativa",
      "n": "numérica",
      "l": "lista"
    },
      "warnings": {
        "summarizeFailure": "Error al resumir “{label}” en “{context}”",
        "pairedMixedTypes": "El análisis pareado requiere respuestas del mismo tipo; obtuvo {types}.",
        "pairedNonBinaryQ": "El análisis pareado cualitativo requiere niveles binarios; obtuvo {levels} niveles.",
        "pairedListNotSupported": "El análisis pareado para respuestas de tipo lista aún no es compatible.",
        "pairedTooFewMomentos": "El análisis pareado requiere al menos 2 momentos.",
        "llSubsetRequired": "El análisis lista × lista requiere un subconjunto de elementos tanto en la predictora como en la respuesta.",
        "multiDbMissingResponse": "La respuesta “{label}” no está presente en todas las bases de datos de las predictoras.",
        "pairedMultiDbNotAllowed": "El análisis pareado requiere todas las respuestas de la misma base de datos."
      },
      "mapping": {
        "invalid": "Asignación no válida para “{label}”",
        "multiple": "Múltiples coincidencias para “{label}”",
        "nomatch": "Sin coincidencia para “{label}”",
        "old_dropped": "La columna anterior “{label}” no está mapeada y se eliminará"
      },
      "errors": {
        "stdlibNotLoaded": "Error: stdlib no cargada",
        "calculationFailed": "Error en el cálculo"
      },
    "options": {
      "lang": { "label": "Idioma", "description": "Idioma de etiquetas y mensajes." },
      "mode": { "label": "Modo", "description": "Renderizar como tabla o como gráfico." },
      "alpha": { "label": "Alfa", "description": "Umbral de significancia del p-valor (default 0,05)." },
      "adjust_kruskal": { "label": "Ajuste post-hoc (Kruskal)", "description": "Corrección de comparaciones múltiples para Dunn." },
      "stat_options_numeric": { "label": "Estadísticas (univariado)", "description": "Qué estadísticas calcular para variables numéricas aisladas." },
      "stat_options_by_group": { "label": "Estadísticas (por grupo)", "description": "Qué estadísticas calcular para numéricas agrupadas por una cualitativa." },
      "include_missing": { "label": "Incluir ausentes", "description": "Mostrar valores ausentes (NA) como categoría en tablas descriptivas. Desactivado, los porcentajes consideran solo los registros válidos." },
      "symbol_style": { "label": "Estilo de símbolos", "description": "Numérico (¹²³) o alfabético (ᵃᵇᶜ) para identificar pruebas en la leyenda." },
      "percent_by": { "label": "Porcentaje por", "description": "Base de los porcentajes en tablas de contingencia: total de cada columna, de cada fila, o de la tabla entera.",
        "chartLabel": "Agrupar por", "chartDescription": "Define los grupos del gráfico y la base de los porcentajes — el grupo es siempre lo que suma 100%. “Columna” agrupa por la respuesta (que pasa al eje de categorías) y “Fila” agrupa por la predictora; “Total” usa el total general y mantiene la predictora en el eje." },
      "label_list_with_column": { "label": "Contextualizar ítems de lista", "description": "Prefijar cada ítem expandido con la etiqueta de su columna y, cuando la otra variable también distingue las secciones, componer el encabezado con ambas. Desactívelo cuando las etiquetas solas ya sean inequívocas." },
      "with_residuals": { "label": "Mostrar residuos", "description": "Símbolos para celdas con residuos estandarizados |z|>1,96 en pruebas χ² significativas." },
      "with_effect_sizes": { "label": "Mostrar tamaño de efecto", "description": "Calcular y mostrar Odds Ratio o Risk Ratio con IC 95% en tablas 2×2." },
      "effect_size_type": { "label": "Tamaño de efecto", "description": "Odds Ratio (default) o Risk Ratio en tablas 2×2." },
      "residual_symbols": { "label": "Símbolos de residuo", "description": "Caracteres para residuos mayores y menores de lo esperado." },
      "missing_label": { "label": "Etiqueta de ausentes", "description": "Texto mostrado para la categoría de valores ausentes." },
      "yes_label": { "label": "Etiqueta \"Sí\"", "description": "Texto de la categoría positiva al expandir listas en binarios." },
      "no_label": { "label": "Etiqueta \"No\"", "description": "Texto de la categoría negativa al expandir listas en binarios." },
      "binary_min_count": { "label": "Conteo mínimo por ítem", "description": "Ítems de lista con conteo bajo este umbral se descartan en la expansión binaria." },
      "chart_theme": { "label": "Tema de colores", "description": "Paleta aplicada a los gráficos. Los primeros temas son tonos de un solo color; los últimos combinan matices distintos, más legibles cuando hay muchas series en la leyenda." },
      "chart_point_size": { "label": "Tamaño del punto", "description": "Radio de marcadores en scatter y gráficos de valores individuales." },
      "chart_show_boxplot": { "label": "Mostrar boxplot", "description": "Superponer boxplot en gráficos numéricos." },
      "chart_show_points": { "label": "Mostrar puntos", "description": "Mostrar la capa de puntos individuales con la línea de tendencia central (media o mediana)." },
      "chart_central_tendency": { "label": "Tendencia central", "description": "Línea trazada sobre los puntos: media (predeterminado) o mediana (preferible para distribuciones asimétricas)." },
      "chart_label_format": { "label": "Formato de etiquetas", "description": "Mostrar conteo, porcentaje o ambos en las barras — o ninguna etiqueta, dejando la lectura a los ejes." },
      "chart_paired_show_lines": { "label": "Líneas individuales (pareado)", "description": "Conectar puntos del mismo individuo entre momentos en análisis pareado." },
      "chart_likert_enabled": { "label": "Modo Likert", "description": "Cuando todas las predictoras son cualitativas con los mismos niveles, generar un único gráfico apilado horizontal." },
      "chart_title_wrap": { "label": "Quiebre de la etiqueta de variable", "description": "Quebrar la etiqueta de la variable en los títulos de los ejes cada N palabras." },
      "chart_bar_orientation": { "label": "Orientación de las barras", "description": "Automática: vertical, pasando a horizontal cuando hay muchas categorías o etiquetas anchas. Vertical u Horizontal la fuerzan." },
      "chart_width_mode": { "label": "Ancho de los gráficos", "description": "Automático: dos gráficos por fila. Ancho completo: un gráfico por fila, ocupando todo el elemento." },
      "chart_x_label_wrap": { "label": "Quiebre de etiquetas de categoría", "description": "Quebrar las etiquetas de categoría cada N palabras." , "likertLabel": "Quiebre de las etiquetas de las variables", "likertDescription": "Quebrar la etiqueta de cada variable del eje cada N palabras."},
      "chart_include_zero": { "label": "Los ejes numéricos incluyen cero", "description": "Forzar los ejes numéricos a empezar en cero." },
      "chart_interactive": { "label": "Gráfico interactivo", "description": "Habilitar zoom, arrastre de ejes y cursor de datos en el gráfico renderizado. Desactivado por defecto (gráfico estático)." },
      "chart_show_title": { "label": "Mostrar título principal", "description": "Mostrar la etiqueta de la(s) variable(s) sobre cada gráfico." },
      "chart_show_xaxis_title": { "label": "Mostrar título del eje X", "description": "Mostrar el título del eje X en el gráfico." },
      "chart_show_yaxis_title": { "label": "Mostrar título del eje Y", "description": "Mostrar el título del eje Y." },
      "chart_legend_position": { "label": "Posición de la leyenda", "description": "Dónde renderizar la leyenda en gráficos multi-serie: arriba, derecha o abajo." },
      "chart_show_legend_title": { "label": "Mostrar título de la leyenda", "description": "Mostrar la etiqueta de la variable de agrupación sobre las entradas de la leyenda; desactive cuando los niveles ya sean auto-explicativos (ej: 'vivo/muerto')." },
      "chart_legend_title_wrap": { "label": "Quiebre del título de la leyenda", "description": "Quebrar el título de la leyenda cada N palabras." },
      "chart_legend_labels_wrap": { "label": "Quiebre de las entradas de la leyenda", "description": "Quebrar cada entrada (nombre de serie) de la leyenda cada N palabras." }
    },
    "report": {
      "elementCaption": "Elemento {n}",
      "tableCaption": "Tabla {n}",
      "chartCaption": "Gráfico {n}",
      "pending": "Análisis pendiente",
      "empty": "Este informe todavía no tiene elementos."
    },
    "help": {
      "topics": {
        "tukey": { "label": "Tukey" },
        "gamesHowell": { "label": "Games-Howell" },
        "dunn": { "label": "Dunn" },
        "pValue": { "label": "Valor p" },
        "nullHypothesis": { "label": "Hipótesis nula" },
        "smallSample": { "label": "Muestra pequeña" },
        "normality": { "label": "Normalidad" },
        "homoscedasticity": { "label": "Homocedasticidad" },
        "multipleComparisons": { "label": "Comparaciones múltiples" },
        "confidenceInterval": { "label": "Intervalo de confianza" },
        "effectSize": { "label": "Tamaño de efecto" },
        "standardizedResiduals": { "label": "Residuos" },
        "listExpansion": { "label": "Variables de lista" },
        "frequencyPercent": { "label": "Frecuencia y %" }
      }
    },
    "chart": {
      "axisLabels": {
        "count": "Conteo",
        "value": "Valor",
        "moment": "Momento"
      }
    },
    "posthoc": {
      "title": "Comparaciones múltiples significativas",
      "comparisonEntry": "Comparaciones significativas para “{predictor}”: {comparisons}",
      "comparisonPair": "“{groupA}” <i>versus</i> “{groupB}” (p{pValue})",
      "significantSymbol": "✔"
    },
    "variants": {
      "warnings": {
        "searchReplace": "Buscar y reemplazar: {details}",
        "numericCoercionReplacements": "Conversión numérica: sustituciones {details}{extra}",
        "numericCoercionRemovedRows": "Conversión numérica: filas eliminadas {details}{extra}",
        "transformSkipped": "Transformación “{fn}” omitió filas: {details}{extra}",
        "cutNoNumeric": "Clasificación: sin valores numéricos para agrupar.",
        "cutInvalidIntervals": "Clasificación: no se pudieron generar intervalos válidos.",
        "cutOutsideValues": "Clasificación: {count} valores fuera de los intervalos definidos.",
        "moreSuffix": " (y {count} más)",
        "cascadeDeleted": "La variante “{label}” también fue eliminada (cascada) porque dependía de la variante eliminada."
      },
      "templates": {
        "search_replace": {
          "q": "Buscar y reemplazar niveles",
          "l": "Buscar y reemplazar valores"
        },
        "merge_levels": {
          "q": "Combinar niveles",
          "l": "Combinar valores"
        },
        "subset": "Mantener subconjunto",
        "fill_missing": "Rellenar celdas vacías",
        "sort_frequency": "Ordenar por frecuencia",
        "sort_levels": "Ordenar niveles",
        "ordinal_scores": "Forzar a numérico",
        "coerce_numeric": "Forzar numérico",
        "cut_intervals": "Dividir en intervalos",
        "transform": "Aplicar transformación"
      }
    },
    "tests": {
      "fisherExact": "Prueba exacta de Fisher",
      "chiSquare": "Chi-cuadrado",
      "anova": "ANOVA",
      "welchAnova": "ANOVA de Welch",
      "kruskalWallis": "Kruskal–Wallis",
      "mannWhitney": "Mann–Whitney",
      "tStudent": "t de Student",
      "pearson": "Correlación de Pearson",
      "spearman": "Correlación de Spearman",
      "pairedT": "t pareada",
      "wilcoxonSigned": "Wilcoxon (rangos con signo)",
      "mcnemar": "McNemar",
      "cochranQ": "Q de Cochran",
      "friedman": "Friedman"
    },
    "popupVariables": {
      "warnings": {
        "pairedNeedsMomentos": "El análisis pareado necesita 2 o más respuestas de esta base de datos.",
        "pairedSameDbRequired": "El análisis pareado requiere todas las respuestas de la misma base de datos.",
        "singleResponseRequired": "Sólo se permite una respuesta para el análisis inferencial.",
        "pairedNoPredictors": "El análisis pareado no usa predictoras.",
        "predictorRequired": "Seleccione al menos una predictora."
      }
    },
    "stats": {
      "labels": {
        "min": "Mínimo",
        "max": "Máximo",
        "range": "Rango",
        "mean_sd": "Media ± DE",
        "median_iqr": "Mediana ± RIC",
        "mode": "Moda",
        "n": "n",
        "n_missing": "Valores ausentes"
      }
    },
    "import": {
      "warnings": {
        "numericCoerced": "fila {row}: {original} → {parsed}",
        "numericDropped": "fila {row}: {original} (no numérico)"
      }
    }
  }
}

const SUPPORTED_LANGUAGES = Object.keys(MESSAGES);

const getGlobalStatz = () => {
  if (typeof globalThis !== 'undefined') {
    if (globalThis.Statz && typeof globalThis.Statz === 'object') return globalThis.Statz;
    if (globalThis.Utils && typeof globalThis.Utils === 'object') return globalThis.Utils;
  }
  return null;
};

const resolveDefaultLanguage = () => {
  const globalStatz = getGlobalStatz();
  const candidate = globalStatz?.DEFAULT_LANG;
  if (!candidate) return DEFAULT_LANG;
  const lowered = String(candidate).trim().toLowerCase();
  if (!lowered) return DEFAULT_LANG;
  const normalized = lowered.replace(/-/g, '_');
  if (MESSAGES[normalized]) return normalized;
  if (LANGUAGE_ALIASES[normalized]) return LANGUAGE_ALIASES[normalized];
  return DEFAULT_LANG;
};

/**
 * Normalize the requested language tag to a supported locale code.
 * @param {string|undefined|null} lang
 * @returns {string}
 */
export function normalizeLanguage(lang) {
  if (!lang) return resolveDefaultLanguage();
  const lowered = String(lang).trim().toLowerCase();
  if (!lowered) return resolveDefaultLanguage();
  const normalized = lowered.replace(/-/g, '_');
  if (MESSAGES[normalized]) return normalized;
  if (LANGUAGE_ALIASES[normalized]) return LANGUAGE_ALIASES[normalized];
  return resolveDefaultLanguage();
}

function getDictionary(lang) {
  const code = normalizeLanguage(lang);
  const fallback = resolveDefaultLanguage();
  return MESSAGES[code] || MESSAGES[fallback] || MESSAGES[DEFAULT_LANG];
}

function interpolate(template, vars = {}) {
  if (typeof template !== 'string') return template;
  return template.replace(/\{(\w+)\}/g, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(vars, key)) {
      const value = vars[key];
      return value === undefined || value === null ? '' : String(value);
    }
    return match;
  });
}

/**
 * Translate a dotted key for the requested language.
 * @param {string} key
 * @param {string|undefined|null} lang
 * @param {Record<string, any>=} vars
 * @returns {any}
 */
export function translate(key, lang, vars = {}) {
  const code = normalizeLanguage(lang);
  const segments = key.split('.');
  let value = MESSAGES[code];
  for (const segment of segments) {
    if (value && Object.prototype.hasOwnProperty.call(value, segment)) {
      value = value[segment];
    } else {
      value = undefined;
      break;
    }
  }
  const fallbackCode = resolveDefaultLanguage();
  if (value === undefined && code !== fallbackCode) {
    return translate(key, fallbackCode, vars);
  }
  if (typeof value === 'string') {
    return interpolate(value, vars);
  }
  return value !== undefined ? value : key;
}

export const t = translate;

export function getTableHeaders(lang) {
  const code = normalizeLanguage(lang);
  return [
    translate('table.columns.variable', code),
    translate('table.columns.description', code)
  ];
}

export function getDefaultMissingLabel(lang) {
  return translate('table.missing', lang);
}

/**
 * Human-readable name for a `col_type` code. Messages shown to the user must not expose the
 * internal `q`/`n`/`l` vocabulary — nobody picked a "q", they picked a qualitative variable.
 * Unknown codes fall back to the code itself rather than rendering a missing-key string.
 * @param {string|null|undefined} colType
 * @param {string|undefined|null} lang
 * @returns {string}
 */
export function getColumnTypeLabel(colType, lang) {
  const code = String(colType ?? '').trim();
  if (!code) return '';
  const key = `columnTypes.${code}`;
  const label = translate(key, lang);
  return label === key ? code : label;
}

export function getBinaryLabels(lang) {
  const code = normalizeLanguage(lang);
  return {
    yes: translate('binary.yes', code),
    no: translate('binary.no', code)
  };
}

export function getSupportedLanguages() {
  return [...SUPPORTED_LANGUAGES];
}

/**
 * The stable identifiers of every test the core can report. These are the KEYS under `tests.*`,
 * not their labels: `test_used` carries the translated name, so a result produced in pt_br says
 * "Qui-quadrado" and one produced in en_us says "Chi-square". Anything that has to recognise a test
 * across languages — a help catalogue, a re-render in another locale — needs the key instead.
 */
export const TEST_KEYS = Object.freeze(Object.keys(MESSAGES[DEFAULT_LANG].tests));

/**
 * The display label for a test key. Pairs with `TEST_KEYS`: callers that set a test should go
 * through this, so the label and the key are produced together and cannot drift apart.
 * @param {string} key
 * @param {string=} lang
 */
export function getTestLabel(key, lang) {
  return translate(`tests.${key}`, lang);
}

export function getMessages(lang) {
  const dict = getDictionary(lang);
  return JSON.parse(JSON.stringify(dict));
}

const api = {
  DEFAULT_LANG,
  normalizeLanguage,
  translate,
  t: translate,
  getTableHeaders,
  getDefaultMissingLabel,
  getColumnTypeLabel,
  getBinaryLabels,
  getSupportedLanguages,
  getMessages,
  TEST_KEYS,
  getTestLabel
};

export default api;
