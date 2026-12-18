import { Box, Button, Card, Flex, Heading, Link, Separator, Text } from '@radix-ui/themes';
import './landing.css';

const features = [
  ['Bring your documents', 'Upload PDFs, Word documents, Markdown, or text files. Once a document is ready, your team can ask questions about it.'],
  ['Check the source', 'See which documents an answer draws from and read the cited excerpts. Open a previous conversation to revisit a question.'],
  ['Work with your team', 'Add teammates to your workspace and assign roles. Owners and admins manage documents, and members can ask questions.'],
];

export function LandingPage({ signedIn = false }: { signedIn?: boolean }) {
  return (
    <div className="landing">
      <header className="landing-header">
        <Flex className="landing-width" align="center" justify="between">
          <Flex align="center" gap="2">
            <span className="landing-mark" aria-hidden="true"><i /><i /><i /></span>
            <Text weight="bold" size="5">KnowledgeHub</Text>
          </Flex>
          <nav aria-label="Main navigation">
            <Button asChild size="2" variant="outline">
              <a href={signedIn ? '#/workspace' : '#/login'}>{signedIn ? 'Go to workspace' : 'Sign in'}</a>
            </Button>
          </nav>
        </Flex>
      </header>
      <main className="landing-width">
        <section className="landing-hero" aria-labelledby="landing-title">
          <Box>
            <Heading as="h1" id="landing-title" className="landing-title">
              Ask a question.<br />Find the answer in <em>your documents.</em>
            </Heading>
            <Text as="p" size="4" color="gray" mt="4" className="landing-intro">
              Give your team a place to ask questions about guides, policies, and notes, with citations that take them back to the source.
            </Text>
            <Flex mt="5" gap="5" align="center" wrap="wrap">
              <Button asChild size="3">
                <a href="#/demo">Try demo <span aria-hidden="true">→</span></a>
              </Button>
              <Button asChild size="3" variant="outline">
                <a href={signedIn ? '#/workspace' : '#/register'}>{signedIn ? 'Go to workspace' : 'Create account'} <span aria-hidden="true">→</span></a>
              </Button>
              <Link size="2" href="#features">Explore features</Link>
            </Flex>
            <Text as="p" size="2" color="gray" mt="3">No sign-up needed. Explore a workspace with sample documents and answers.</Text>
          </Box>
          <figure className="landing-example" aria-labelledby="example-label">
            <figcaption id="example-label">Example workspace</figcaption>
            <Card className="landing-source" size="2">
              <Flex align="center" gap="3">
                <span className="landing-file" aria-hidden="true">PDF</span>
                <Text weight="bold" size="2">Team handbook.pdf</Text>
              </Flex>
              <Separator size="4" my="3" />
              <Text as="p" size="2" weight="bold">Learning budget</Text>
              <blockquote>“Each teammate can spend up to $500 per year on courses and books.”</blockquote>
            </Card>
            <Card className="landing-answer" size="3">
              <Text as="p" size="3" weight="bold">Can I use my learning budget for books?</Text>
              <Separator size="4" my="3" />
              <Text as="p" size="2">Yes. Books and courses both count toward your $500 annual learning budget.</Text>
              <Text as="p" size="1" mt="3" weight="medium" color="violet">[1] Team handbook.pdf</Text>
            </Card>
          </figure>
        </section>
        <section id="features" className="landing-features" aria-labelledby="features-title">
          <Heading as="h2" size="6" id="features-title">Inside your workspace</Heading>
          <div className="landing-feature-grid">
            {features.map(([title, description]) => (
              <Box key={title}>
                <Heading as="h3" size="4">{title}</Heading>
                <Text as="p" size="3" color="gray" mt="2">{description}</Text>
              </Box>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
