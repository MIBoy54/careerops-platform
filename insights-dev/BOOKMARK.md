# Resume CareerOps DEV

Branch `codex/dev-workflow-integration` includes the merged application, branding, Explore navigation, guest preview and Customer Insights.

Open [DEV](http://127.0.0.1:4187/dev), [guest](http://127.0.0.1:4187/demo), [private workspace](http://127.0.0.1:4187/prod) or [Customer Insights](http://127.0.0.1:4187/admin). All four addresses run locally. The private workspace simulates production.

To resume after shutdown, start Docker Desktop and the careerops-insights-fixture container, then run Start DEV.cmd from this folder. The local code is in the user's .codex/careerops-dev-login.txt file. Keep credentials and databases out of version control.

See [validation](VALIDATION.md). Next gate is Bruce's approval for QA. Configure hosted authentication and separate storage before testing private and guest access, analytics and feedback in QA. Do not deploy the local adapter as a hosted service.
