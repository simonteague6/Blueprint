# Changelog

## [0.3.0](https://github.com/simonteague6/Blueprint/compare/v0.2.0...v0.3.0) (2026-12-12)


### Features

* **ui:** complete ui overhaul ([#137](https://github.com/simonteague6/Blueprint/issues/137)) ([abc9806](https://github.com/simonteague6/Blueprint/commit/abc9806074e9f70baa7fb6884db7d534a69b9aeb))
* **ui:** unify Blueprint workspaces and make the topic graph explorable ([79776e4](https://github.com/simonteague6/Blueprint/commit/79776e46821eb88778023f842a89516e17f00457))


### Bug Fixes

* **ci:** stabilize port fallback and current-period tests ([#139](https://github.com/simonteague6/Blueprint/issues/139)) ([ed47057](https://github.com/simonteague6/Blueprint/commit/ed47057e3e5480cb7cab1e29c56a993398d92a43))

## [0.2.0](https://github.com/simonteague6/Blueprint/compare/v0.1.0...v0.2.0) (2026-12-03)


### Features

* **backup:** add verified backup and restore lifecycle commands ([f283fa2](https://github.com/simonteague6/Blueprint/commit/f283fa2bead6b92dcd135324c98f05a942b2220d))
* **backup:** add verified live snapshots with blueprint backup ([a96b02a](https://github.com/simonteague6/Blueprint/commit/a96b02adfaca52ccb7a9204060dd1988085e6da2))
* **cli:** add noun-verb read commands over the shared backend ([d09fe80](https://github.com/simonteague6/Blueprint/commit/d09fe808567e99327abd0eaf31f77ab5f3d24004))
* **cli:** add the apply writer over stdin and files ([5ce4273](https://github.com/simonteague6/Blueprint/commit/5ce4273ff91cfceba61f1e2caf1606dd2e22f9bf))
* **cli:** add the CLI surface, agent manual, and companion skill ([5bad236](https://github.com/simonteague6/Blueprint/commit/5bad2364030afc8578de86ccf620ced2bdba432b))
* **cli:** add the remaining read commands and list filters ([9a2711c](https://github.com/simonteague6/Blueprint/commit/9a2711c27fbeeb24c221ce8fbe6e4bc10b628f6f))
* **cli:** generate and serve the agent manual ([e783c12](https://github.com/simonteague6/Blueprint/commit/e783c12a28fba08c8ee6c352026d9d6106849fa0))
* **cli:** generate the agent surface from one source ([9c5fa71](https://github.com/simonteague6/Blueprint/commit/9c5fa71c98338e9ea0c3489848d24f993872f7d5))
* **manual:** teach agent-led onboarding ([d2007bf](https://github.com/simonteague6/Blueprint/commit/d2007bf3f4c8ed264d6db8221dc8ae97b8f9d146))
* **mcp:** add commitment, period, and resource reads ([02291f1](https://github.com/simonteague6/Blueprint/commit/02291f180cc0f58cb794441473dbd73f9ad4efb0))
* **mcp:** add commitment, period, and resource reads ([#81](https://github.com/simonteague6/Blueprint/issues/81)) ([6dbd8b1](https://github.com/simonteague6/Blueprint/commit/6dbd8b181b73392485f2b13d8e0b903dcbc0462a))
* **mcp:** add full apply_changes writer contract ([2b130c3](https://github.com/simonteague6/Blueprint/commit/2b130c3462a4ad494f58e28f837f64d08881b185))
* **mcp:** add orientation tools and career-direction writer ([6c380c2](https://github.com/simonteague6/Blueprint/commit/6c380c2422a0e5433579ca145c17ce46c72e0513))
* **mcp:** add orientation tools and career-direction writer ([#80](https://github.com/simonteague6/Blueprint/issues/80)) ([95d0a49](https://github.com/simonteague6/Blueprint/commit/95d0a4921969d339701f8ebac1229b85cecbed80))
* **mcp:** add the area 08 MCP tool surface and write model ([3525413](https://github.com/simonteague6/Blueprint/commit/35254134787d44d027b20e1a1c4e71fd5362cf44))
* **mcp:** add topic and proficiency reads ([#82](https://github.com/simonteague6/Blueprint/issues/82)) ([56e8c7b](https://github.com/simonteague6/Blueprint/commit/56e8c7b8d42929611c0d83af27e7dd0485351c02))
* **mcp:** add topic and proficiency reads ([#82](https://github.com/simonteague6/Blueprint/issues/82)) ([3918871](https://github.com/simonteague6/Blueprint/commit/39188719aa84345467dcd8294cf4b78758ba5707))
* **mcp:** complete the write surface for all typed operations ([#83](https://github.com/simonteague6/Blueprint/issues/83)) ([b5a95ae](https://github.com/simonteague6/Blueprint/commit/b5a95aef83dc4540dfcd7aad83e9f2f27a053f11))
* **mcp:** prove the nine handoff workflows ([#84](https://github.com/simonteague6/Blueprint/issues/84)) ([62c161b](https://github.com/simonteague6/Blueprint/commit/62c161ba1782448ee698bba0a866d8dbdf34a986))
* **onboarding:** teach agent-led setup in the agent manual ([65b2315](https://github.com/simonteague6/Blueprint/commit/65b23154521fd6de62fd5e2e55374c1b8ea982c2))
* **release:** publish to npm from main ([48e99cd](https://github.com/simonteague6/Blueprint/commit/48e99cd2e357a1245e1dce20d3f4854d5ae0d5df))
* **release:** publish to npm from main ([d749278](https://github.com/simonteague6/Blueprint/commit/d749278eec5fb7565988e1a062420d9a2eef386b))
* **restore:** verify first, snapshot the old dataset, and swap atomically ([c5e6c84](https://github.com/simonteague6/Blueprint/commit/c5e6c84dab6ccedafa08a2df9f31ea260713f14f))
* **scripts:** add idempotent seed and one-command screenshot flows ([7a8b2d7](https://github.com/simonteague6/Blueprint/commit/7a8b2d7128e7a3ebca0e8404d8df98a510341fca))
* **skill:** generate the router skill and document skills.sh install ([f71d602](https://github.com/simonteague6/Blueprint/commit/f71d6027cc090bed535a319379d636a82cab7431))


### Bug Fixes

* **backup:** address review findings ([b2d61e4](https://github.com/simonteague6/Blueprint/commit/b2d61e47cdfd03d378391fa074372a9ce2e6f4ab))
* **ci:** fail the gate when a required job fails ([a205eb0](https://github.com/simonteague6/Blueprint/commit/a205eb0b1cea15a06830568258c10277a8f5a551))
* **ci:** make a failed required job block the merge ([2715e3d](https://github.com/simonteague6/Blueprint/commit/2715e3d4f2d3171a48e71eff254bf9a750e01d83))
* **cli:** treat malformed global option values as usage errors ([d2cfe91](https://github.com/simonteague6/Blueprint/commit/d2cfe91cf14a2faea74a9879b98dec64760032ac))
* **commitments:** reject filters naming deleted records ([c3775e2](https://github.com/simonteague6/Blueprint/commit/c3775e2e20145955b3055914912a795b54f5bf5c))
* **manual:** address onboarding review findings ([b573393](https://github.com/simonteague6/Blueprint/commit/b573393d84a5d96864c6c2fbfe139e601c3b68af))
* **release:** keep generated headers version-independent ([f225aa6](https://github.com/simonteague6/Blueprint/commit/f225aa6499065759fccd25f6171f0e3517480425))
* **writes:** return the write envelope for invalid apply bodies ([7de668d](https://github.com/simonteague6/Blueprint/commit/7de668d0ccbe0cd59e282488df770601d05c5078))
