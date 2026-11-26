# Civic Beliefs survey sources

The Civic Beliefs map shows weighted responses to selected publicly documented survey questions. It uses the latest completed survey or survey wave available before January 1 of the campaign's start year. The survey date stays visible as the campaign advances. Survey results describe respondents and their survey area at the time of fieldwork. Government type, party and reforms are separate game data. No observation means the source set has no suitable result for that question and start year.

| In-game question | Reported answer | Source years |
| --- | --- | --- |
| Trust in other people | Most people can be trusted | IVS survey waves ending 1984–2022 |
| Importance of family | Very important | IVS survey waves ending 1993–2022 |
| Trust in national government | A lot or some | Wellcome surveys in 2018 and 2025 |
| Trust in science | A lot or some | Wellcome surveys in 2018, 2020 and 2025 |

## Integrated Values Surveys

The European Values Study and World Values Survey provide the source surveys. The game uses the adult survey aggregates processed and published by Our World in Data. Its percentages include “don't know” and “no answer” when available, with inapplicable or unasked responses excluded. Reported years represent survey-wave endpoints. The date does not imply fieldwork took place in the same year in every country. The United Kingdom values with scope annotations describe England, Scotland and Wales. [Integrated Values Surveys](https://www.worldvaluessurvey.org/WVSEVStrend.jsp) · [Social trust data](https://ourworldindata.org/grapher/self-reported-trust-attitudes) · [Family importance data](https://ourworldindata.org/grapher/how-important-family-is-to-people-in-life)

## Wellcome Global Monitor

The 2018 and 2025 estimates come from Wellcome's public country-level tables, which publish weighted shares by response. The game adds the shares who answered “a lot” and “some” and follows the published tables' rounding. Where supplied, `n` is the unweighted total of respondents to that item, including nonresponses listed in the table. Wellcome published the 2025 fieldwork in 2026. China used an online panel in 2025, which Wellcome cautions may limit over-time comparison. Wellcome's 2020 science aggregates come from Our World in Data. [2018 country tables](https://wellcome.org/insights/reports/wellcome-global-monitor/2018/appendix-country-level-data) · [2020 science data](https://ourworldindata.org/grapher/share-people-trust-science) · [2025 fieldwork and country tables](https://wellcome.org/insights/reports/wellcome-global-monitor-2026/data) · [2025 methods](https://cms.wellcome.org/sites/default/files/2026-10/wellcome-global-monitor-2026-technical-report.pdf)

## Refresh the country aggregates

Download these public aggregate inputs to an ignored working directory. Keep the given filenames for the builder.

- [self-reported-trust-attitudes.csv](https://ourworldindata.org/grapher/self-reported-trust-attitudes.csv)
- [how-important-family-is-to-people-in-life.csv](https://ourworldindata.org/grapher/how-important-family-is-to-people-in-life.csv)
- [share-people-trust-science.csv](https://ourworldindata.org/grapher/share-people-trust-science.csv)
- [wellcome-2018.xlsx](https://wellcome.org/sites/default/files/wgm2018-country-level-data-1806.xlsx)
- [wellcome-2026.zip](https://cms.wellcome.org/sites/default/files/2026-10/Wellcome%20Global%20Monitor%202026%20Cross%20Tabs.zip)

Run `python scripts/build-civic-beliefs.py <download-directory>` to regenerate `src/civic-beliefs.json`. The generated file contains the source SHA-256 checksums, normalized survey-area identities and selected responses. Only country-level results enter the game.
