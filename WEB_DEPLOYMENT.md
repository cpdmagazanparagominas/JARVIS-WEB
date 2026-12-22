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
