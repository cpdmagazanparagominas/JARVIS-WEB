# JARVIS — Nossa IA: implantação na nuvem

Esta branch prepara o JARVIS original para funcionar por um único endereço HTTPS, mantendo a interface HUD e os módulos do projeto. O navegador não precisa instalar Python, Node.js, Git ou qualquer outro programa.

## 1. Criar o serviço hospedado

1. Abra [Configurar o JARVIS no Render](https://dashboard.render.com/blueprint/new?repo=https%3A%2F%2Fgithub.com%2Fcpdmagazanparagominas%2FJARVIS-WEB%2Ftree%2Fjarvis-ajustes-nuvem).
2. Conecte sua conta GitHub ao Render, caso seja solicitado, e autorize o acesso ao repositório `cpdmagazanparagominas/JARVIS-WEB`.
3. Confira se a branch selecionada é `jarvis-ajustes-nuvem` e se o Blueprint Path é `render.yaml`.
4. Revise o serviço `jarvis-nossa-ia`, preencha as duas variáveis privadas e inicie o deploy.
5. Antes de iniciar o servidor, o Render executa `npm ci`, `npm test` e verificações de sintaxe; se algum teste falhar, a publicação é interrompida.

Documentação oficial: https://render.com/docs/infrastructure-as-code

## 2. Preencher as configurações privadas

O Blueprint solicita somente duas variáveis privadas para a primeira publicação:

- `GEMINI_API_KEY`: chave de API do Gemini para respostas de texto. Cole somente no campo privado do Render.
- `JARVIS_ACCESS_PASSWORD`: senha exclusiva com pelo menos 16 caracteres. Guarde-a em um gerenciador de senhas. Não a coloque no GitHub nem envie pelo chat.

Os valores não estão no código. O servidor recusa iniciar se a senha privada não tiver o tamanho mínimo. Com essas duas configurações, o JARVIS já pode conversar e usar uma voz pt-BR disponível no navegador.

A voz premium Algenib é opcional e pode ser habilitada depois adicionando `GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON` como variável privada no Render. Ela exige uma conta de serviço do Google Cloud com a Vertex AI API habilitada e a função Vertex AI User. Essa credencial deve ser criada e configurada pelo titular ou administrador autorizado do projeto, com faturamento e alertas de uso revisados antes de habilitar TTS.

O modelo padrão é `gemini-3.8-flash`, com alternativa `gemini-3.5-flash-lite` quando o primeiro modelo for informado como indisponível. Ambos podem ser sobrescritos no painel privado do Render se o acesso da chave exigir outro modelo compatível.

Documentação de modelos Gemini: https://ai.google.dev/gemini-api/docs/models

## 3. Abrir o JARVIS

Quando o Render concluir a publicação, use a URL HTTPS exibida no painel do serviço. A raiz do endereço abre o próprio JARVIS; a interface e o endpoint da IA usam o mesmo domínio.

1. Abra a URL do serviço no Chrome ou Edge.
2. Informe a senha definida em `JARVIS_ACCESS_PASSWORD`.
3. Aguarde o status inicial e envie uma mensagem de teste.
4. O endpoint `/api/status` informa se o servidor está online e se a chave Gemini foi configurada, sem revelar a chave.

## 4. Atualizações futuras

O serviço está ligado à branch `jarvis-ajustes-nuvem`. Com o auto-deploy ativo, novos commits nessa branch iniciam uma nova publicação. O projeto original do desenvolvedor não é alterado.

## 5. Limites importantes do modo web

- Voz e microfone dependem das permissões e do suporte do navegador.
- O backend hospedado responde à IA; ele não executa comandos no computador do visitante, não abre programas locais e não lê arquivos do computador.
- Gmail e alguns provedores opcionais exigem suas próprias credenciais OAuth/API e ainda não ficam ativos apenas por configurar o Gemini.
- O plano gratuito do Render pode suspender o serviço após inatividade. A primeira abertura após uma suspensão pode demorar; consulte os limites atuais do plano antes de uso contínuo.
- Configure limites e alertas de uso no provedor Gemini. A senha protege o acesso ao aplicativo, mas não substitui limites de custo e monitoramento.

Documentação do Render sobre serviços web e variáveis privadas:
- https://render.com/docs/web-services
- https://render.com/docs/configure-environment-variables


## 6. Voz brasileira do JARVIS

A voz avançada usa o **Gemini 3.8 Flash TTS (Vertex AI)**, com a voz predefinida `Algenib`. O Google descreve essa voz como rouca; a direção de fala do JARVIS pede português brasileiro natural, registro mais grave, dicção clara, ritmo moderado e tom calmo/confiante. É uma voz sintética original, não uma cópia da voz de um ator.

A síntese é executada no servidor pelo endpoint oficial Vertex AI `generateContent`; o navegador recebe apenas o WAV. O modelo não aceita a API Interactions. A chave `GEMINI_API_KEY` do chat de texto não autentica o Gemini 3.8 Flash TTS: o TTS usa uma conta de serviço do Google Cloud com credenciais privadas.

### Configuração necessária na nuvem

1. Use um projeto Google Cloud cujo titular/administrador possa configurar faturamento e acesso.
2. Ative a **Vertex AI API** (`aiplatform.googleapis.com`) no projeto e confirme que o faturamento está configurado.
3. Crie uma conta de serviço dedicada ao JARVIS e conceda somente o papel **Vertex AI User** (`roles/aiplatform.user`) para esse projeto.
4. Gere a chave JSON dessa conta de serviço e mantenha o arquivo em local seguro.
5. No painel privado do Render, adicione o conteúdo JSON inteiro como `GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON`. O servidor obtém o ID do projeto do próprio JSON; `GOOGLE_CLOUD_PROJECT_ID` é opcional para sobrescrever.
6. Não envie esse JSON pelo chat, não o coloque em arquivos públicos e não faça commit dele no GitHub.

A branch já declara `GOOGLE_CLOUD_SERVICE_ACCOUNT_JSON` como variável privada no Blueprint. O endpoint `/api/speech` usa OAuth de curta duração e o escopo `cloud-platform`; a credencial nunca vai para o navegador. Se a conta de serviço não estiver configurada ou não tiver acesso, o JARVIS usa a voz pt-BR disponível no próprio navegador como alternativa.

Documentação oficial:
- [Gemini 3.8 Flash TTS: modelo, voz Algenib e API GenerateContent](https://docs.cloud.google.com/gemini/platform/models/gemini/3-8-flash-tts)
- [Gerar fala com Gemini TTS: exemplos REST, WAV e autenticação](https://docs.cloud.google.com/gemini/platform/models/text-to-speech?hl=pt)
- [Ativar APIs e atribuir o papel Vertex AI User à conta de serviço](https://docs.cloud.google.com/workflows/docs/tutorials/use-vertex-ai-models?hl=pt)

### Custos

**O Gemini 3.8 Flash TTS é um recurso cobrado, sem limite gratuito listado na tabela de preços consultada.** A tabela atual indica US$ 9 por milhão de tokens de áudio até 31 de dezembro de 2026 e US$ 18 por milhão a partir de 1º de janeiro de 2027, além do custo de entrada de texto. O faturamento, as cotas e os alertas devem ser configurados pelo titular/administrador do projeto antes de habilitar a voz avançada. Consulte os valores atuais antes de usar: [preços oficiais de Gemini TTS](https://cloud.google.com/text-to-speech/pricing).

Sem a credencial privada do Google Cloud, o aplicativo ainda consegue falar usando uma voz pt-BR instalada/disponível no navegador; a voz Algenib de alta qualidade só fica ativa depois da configuração do Vertex AI.

