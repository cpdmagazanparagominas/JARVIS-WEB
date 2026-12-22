# JARVIS — Nossa IA: implantação na nuvem

Esta branch prepara o JARVIS original para funcionar por um único endereço HTTPS, mantendo a interface HUD e os módulos do projeto. O navegador não precisa instalar Python, Node.js, Git ou qualquer outro programa.

## 1. Criar o serviço hospedado

1. Entre no Render e abra **New → Blueprint**.
2. Conecte a conta GitHub que possui `cpdmagazanparagominas/JARVIS-WEB`.
3. Selecione o repositório `cpdmagazanparagominas/JARVIS-WEB`.
4. Selecione a branch `jarvis-ajustes-nuvem`.
5. Use `render.yaml` como Blueprint Path.
6. Revise o serviço `jarvis-nossa-ia` e inicie o deploy. Antes de iniciar o servidor, o Render executa `npm ci`, `npm test` e verificações de sintaxe; se algum teste falhar, a publicação é interrompida.

Documentação oficial: https://render.com/docs/infrastructure-as-code

## 2. Preencher as duas configurações privadas

O Blueprint solicita duas variáveis secretas:

- `GEMINI_API_KEY`: crie/consulte uma chave no Google AI Studio. Cole somente no campo privado do Render.
- `JARVIS_ACCESS_PASSWORD`: crie uma senha exclusiva com pelo menos 16 caracteres. Guarde-a em um gerenciador de senhas. Não a coloque no GitHub nem envie pelo chat.

Os valores não estão no código. O servidor recusa iniciar se a senha privada não tiver o tamanho mínimo.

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

A branch usa o Gemini 3.8 Flash TTS pela mesma variável privada `GEMINI_API_KEY`; não é necessário colocar outra chave no navegador nem instalar um programa no computador.

- Voz predefinida: `Algenib` (masculina, timbre descrito pelo Google como gravelly).
- Idioma: detectado a partir da fala em português brasileiro.
- Direção de fala: calma, segura, clara e com pausas naturais.
- O browser bridge chama `POST /api/speech`; o áudio WAV é sintetizado no servidor e enviado ao navegador.
- Se a síntese cloud falhar ou o navegador bloquear a reprodução do áudio, o app tenta uma voz pt-BR que já esteja disponível no navegador.

Teste oficial de vozes: https://aistudio.google.com/generate-speech
Guia oficial Gemini TTS: https://ai.google.dev/gemini-api/docs/speech-generation

A voz é uma persona sintética original com estilo de assistente tecnológico; não é uma cópia da voz do ator dos filmes. O modelo identifica automaticamente o idioma e o Gemini 3.8 Flash TTS oferece suporte a português brasileiro.

### Uso e custos

A tabela oficial do Gemini Developer API lista o Gemini 3.8 Flash TTS com uma camada gratuita sujeita a limites e preço por uso no nível pago. Na tabela consultada em 22 de dezembro de 2026, a saída de áudio custa US$ 9 por milhão de tokens até 31 de dezembro de 2026 e US$ 18 por milhão de tokens a partir de 1º de janeiro de 2027. Confira a tabela atual e os limites da sua chave antes de uso frequente: https://ai.google.dev/gemini-api/docs/pricing.
